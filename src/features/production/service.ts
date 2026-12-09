import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { getStandardRates } from "@/features/cost-rates/queries";
import { materialOverheadOf } from "@/features/cost-rates/rates";
import { confirmProductionCost } from "@/features/costs/service";
import { assertEmployed } from "@/features/employees/employment";
import { fitsUnit } from "@/features/items/schema";
import { notify } from "@/features/notifications/service";
import { checkMaterials } from "@/features/production/availability";
import { checkCapacity } from "@/features/production/capacity";
import { PRODUCTION_AUDIT_COLUMNS, describeAssignees } from "@/features/production/columns";
import { operationCost, plannedMinutesOf, roundYen } from "@/features/production/cost";
import {
  type ProductionOrderDetail,
  getLastAssignment,
  productionOrderInclude,
  unplannedQuantityOf,
} from "@/features/production/queries";
import { scheduleBackward, scheduleForward, stepDays } from "@/features/production/schedule";
import { type AssignmentInput, PRODUCTION_STATUS, type ProductionPlanInput } from "@/features/production/schema";
import { activeOrderLine, purchaseRequestInclude } from "@/features/purchase-requests/queries";
import { PURCHASE_REQUEST_STATUS_LABELS } from "@/features/purchase-requests/schema";
import { requirementFor } from "@/features/products/bom";
import { getBomOn, getCurrentRouting } from "@/features/products/queries";
import type { Prisma } from "@/generated/prisma/client";
import type { ProductionOrderStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions } from "@/lib/audit";
import { businessToday, formatDate, formatDecimal, fromIsoDate, toIsoDate } from "@/lib/format";
import { type Decimal, sum, toDecimal } from "@/lib/money";
import { assertStatus, usersWithPermission } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";

type Target = { id: string; version: number };

export const productionLabel = (row: { number: string; item: { name: string } }) => `${row.number} ${row.item.name}`;

/** 部品構成と工程を、数量に応じた部材と予定に展開する */
async function buildPlan(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  input: ProductionPlanInput,
  current?: ProductionOrderDetail,
) {
  const product = await tx.product.findUnique({ where: { itemId: input.itemId }, include: { item: true } });
  if (!product || (!product.item.isActive && product.itemId !== current?.itemId)) {
    const message = "使用中の製品を選択してください。";
    throw new BusinessError(message, { itemId: message });
  }
  if (!fitsUnit(input.quantity, product.item.unit)) {
    const message = `${product.item.unit}単位の整数で入力してください。`;
    throw new BusinessError(message, { quantity: message });
  }
  if (input.managerId && input.managerId !== current?.managerId) {
    await assertEmployed(tx, context, input.managerId, "managerId");
  }
  const routing = await getCurrentRouting(tx, product.itemId);
  const steps = routing?.steps ?? [];
  if (!routing || steps.length === 0) {
    throw new BusinessError(`製品「${product.item.name}」の工程が登録されていません。先に製品の工程を登録してください。`);
  }
  const calendar = await loadCalendar(tx);
  const minutes = steps.map((step) => plannedMinutesOf(step, input.quantity));
  const days = steps.map((step, index) =>
    stepDays({ ...step.process, outsourceDays: step.outsourceDays, plannedMinutes: minutes[index]!.toNumber() }),
  );
  const schedule =
    input.schedule === "BACKWARD"
      ? scheduleBackward(days, input.baseDate, calendar)
      : scheduleForward(days, input.baseDate, calendar);

  // 部品構成は、製造を始める日に適用している版を使う
  const { plannedStart } = schedule[0]!;
  const bom = await getBomOn(tx, product.itemId, plannedStart);
  if (!bom && (await tx.bom.count({ where: { productId: product.itemId } })) > 0) {
    const message = `開始予定日(${formatDate(fromIsoDate(plannedStart))})に使える部品構成がありません。日程か、部品構成の適用開始日を確認してください。`;
    throw new BusinessError(message, { baseDate: message });
  }
  const materials = (bom?.lines ?? []).map((line, index) => ({
    lineNumber: index + 1,
    itemId: line.componentItemId,
    requiredQuantity: requirementFor(line, line.component.unit, input.quantity).toString(),
    standardCost: line.component.standardCost,
  }));
  // 作り直しても担当者は残す。新しい計画では、同じ製品を前回作ったときの担当者を引き継ぐ
  const previous = current ? null : await getLastAssignment(tx, product.itemId);
  const assigneeOf = (step: (typeof steps)[number]) => {
    if (step.process.isOutsourced) return null;
    if (current) {
      const rows = current.operations.filter((row) => row.processId === step.processId);
      return (rows.find((row) => row.sequence === step.sequence) ?? rows[0])?.assigneeId ?? null;
    }
    const assignee = previous?.operations.find((row) => row.processId === step.processId)?.assignee;
    return assignee && !assignee.retirementDate ? assignee.id : null;
  };
  // 見込み原価は、製造を始める日に適用している単価と配賦方法で計算する
  const { policy, rates } = await getStandardRates(
    tx,
    plannedStart,
    steps.map((step) => step.processId),
  );
  const operations = steps.map((step, index) => ({
    sequence: step.sequence,
    processId: step.processId,
    isOutsourced: step.process.isOutsourced,
    supplierId: step.process.supplierId,
    plannedMinutes: minutes[index]!.toString(),
    setupMinutes: step.setupMinutes,
    runMinutes: step.runMinutes,
    laborRate: rates.get(step.processId)!.laborRate.toString(),
    overheadRate: rates.get(step.processId)!.overheadRate.toString(),
    outsourceUnitPrice: step.outsourceUnitPrice,
    plannedDays: schedule[index]!.plannedDays,
    plannedStart: fromIsoDate(schedule[index]!.plannedStart),
    plannedEnd: fromIsoDate(schedule[index]!.plannedEnd),
    assigneeId: assigneeOf(step),
    notes: step.notes,
  }));
  const costs = operations.map((operation) => operationCost(operation, operation.plannedMinutes, input.quantity));
  const yen = (values: Decimal[]) => roundYen(sum(values)).toString();
  const materialCost = sum(materials.map((line) => toDecimal(line.requiredQuantity).mul(toDecimal(line.standardCost))));

  return {
    header: {
      itemId: input.itemId,
      bomId: bom?.id ?? null,
      routingId: routing.id,
      salesOrderLineId: input.salesOrderLineId,
      quantity: input.quantity,
      priority: input.priority,
      departmentId: input.departmentId,
      managerId: input.managerId,
      dueDate: fromIsoDate(input.dueDate),
      notes: input.notes,
      plannedStart: operations[0]!.plannedStart,
      plannedEnd: operations.at(-1)!.plannedEnd,
      plannedMaterialCost: yen([materialCost]),
      plannedLaborCost: yen(costs.map((cost) => cost.labor)),
      plannedOverheadCost: yen([...costs.map((cost) => cost.overhead), materialOverheadOf(policy, materialCost)]),
      plannedOutsourcingCost: yen(costs.map((cost) => cost.outsourcing)),
    },
    materials,
    operations,
    bomRevision: bom?.revision ?? null,
    calendar,
  };
}

/** 受注に結び付ける計画で、不良を見込んで残りの数より多く作れる割合。これより多く作る分は、在庫用の計画にする */
export const PLAN_ALLOWANCE_RATE = "1.1";

/**
 * 受注の取消や変更と同時に計画ができないよう、受注の行をロックして確認する。
 * 必要な数をすでに計画している明細は断る。分けて作る計画と、不良で足りなくなった分の計画は登録できる。
 * 不良を見込んで多めに作る分は、残りの数の 1 割までにする。
 */
async function assertPlannableLine(
  tx: Prisma.TransactionClient,
  { salesOrderLineId: lineId, itemId, quantity }: ProductionPlanInput,
  editingId?: string,
) {
  if (!lineId) return;
  const line = await tx.salesOrderLine.findUnique({ where: { id: lineId } });
  if (!line) throw new BusinessError("対象の受注明細が見つかりません。受注の内容を確認してください。");
  await lockRow(tx, "sales_orders", line.salesOrderId);
  const order = await tx.salesOrder.findUniqueOrThrow({ where: { id: line.salesOrderId } });
  assertStatus(order.status, ["CONFIRMED"], "確定した受注だけ、生産を計画できます。");
  if (line.itemId !== itemId) throw new BusinessError("受注と異なる製品は計画できません。");
  const { line: planned, unplanned } = await unplannedQuantityOf(tx, lineId, editingId);
  if (unplanned.isZero()) {
    const numbers = planned.productionOrders.map((row) => row.number).join("、");
    throw new BusinessError(
      numbers
        ? `受注「${order.number}」のこの明細は、必要な数をすでに計画しています(${numbers})。余分に作る場合は、受注に結び付けずに、在庫用の計画を登録してください。`
        : `受注「${order.number}」のこの明細は、すべて出荷しています。`,
    );
  }
  const limit = unplanned.mul(PLAN_ALLOWANCE_RATE).ceil();
  if (toDecimal(quantity).gt(limit)) {
    const message = `受注「${order.number}」の残りは ${formatDecimal(unplanned)} です。不良を見込んで多めに作る場合も、${formatDecimal(limit)} までにしてください。それより多く作る分は、受注に結び付けずに、在庫用の計画を登録してください。`;
    throw new BusinessError(message, { quantity: message });
  }
}

/** 登録せずに、日程と、工程の負荷、部材がそろうかどうかを確かめる */
export async function previewProductionPlan(context: ServiceContext, input: ProductionPlanInput, editingId?: string) {
  const { plan, materials, processes } = await db.$transaction(async (tx) => {
    await assertPlannableLine(tx, input, editingId);
    const current = editingId
      ? await tx.productionOrder.findUniqueOrThrow({ where: { id: editingId }, include: productionOrderInclude })
      : undefined;
    const plan = await buildPlan(tx, context, input, current);
    const materials = await checkMaterials(tx, plan.materials, {
      startDate: toIsoDate(plan.header.plannedStart),
      own: current?.materials,
    });
    const processes = await tx.process.findMany({ where: { id: { in: plan.operations.map((row) => row.processId) } } });
    return { plan, materials, processes };
  });
  const capacity = await checkCapacity(plan.operations, plan.calendar, editingId);
  return {
    bomRevision: plan.bomRevision,
    materials,
    operations: plan.operations.map((row, index) => ({
      sequence: row.sequence,
      process: processes.find((process) => process.id === row.processId)!.name,
      isOutsourced: row.isOutsourced,
      minutes: row.plannedMinutes,
      start: toIsoDate(row.plannedStart),
      end: toIsoDate(row.plannedEnd),
      ...capacity[index]!,
    })),
  };
}

export async function createProductionOrder(context: ServiceContext, input: ProductionPlanInput) {
  return db.$transaction(async (tx) => {
    await assertPlannableLine(tx, input);
    const { header, materials, operations } = await buildPlan(tx, context, input);
    const row = await tx.productionOrder.create({
      data: {
        ...header,
        number: await nextDocumentNumber(tx, "MO", businessToday(nowOf(context))),
        createdById: context.actor?.id,
        createdAt: context.now,
        materials: { create: materials },
        operations: { create: operations },
      },
      include: productionOrderInclude,
    });
    if (input.salesOrderLineId) {
      await tx.salesOrderLine.update({ where: { id: input.salesOrderLineId }, data: { fromStock: false } });
    }
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "productionOrder",
      entityId: row.id,
      entityLabel: productionLabel(row),
      summary: `生産計画「${productionLabel(row)}」を登録しました`,
      changes: diffDescriptions({}, describe(PRODUCTION_AUDIT_COLUMNS, row)),
    });
    return { id: row.id, number: row.number };
  });
}

/** 計画を作り直す。最新の部品構成と工程も反映する */
export async function updateProductionOrder(
  context: ServiceContext,
  { id, version }: Target,
  input: ProductionPlanInput,
) {
  await db.$transaction(async (tx) => {
    // 受注、製造指示の順にロックする
    await assertPlannableLine(tx, input, id);
    const before = await findForUpdate(tx, { id, version });
    assertStatus(before.status, ["PLANNED"], "製造指示を発行したあとは変更できません。計画に戻してから変更してください。");
    if (before.itemId !== input.itemId || before.salesOrderLineId !== input.salesOrderLineId) {
      throw new BusinessError("製品と受注は変更できません。計画を取り消して、作り直してください。");
    }
    const { header, materials, operations } = await buildPlan(tx, context, input, before);
    await tx.productionOrderMaterial.deleteMany({ where: { productionOrderId: id } });
    await tx.productionOrderOperation.deleteMany({ where: { productionOrderId: id } });
    const after = await tx.productionOrder.update({
      where: { id },
      data: {
        ...header,
        version: { increment: 1 },
        materials: { create: materials },
        operations: { create: operations },
      },
      include: productionOrderInclude,
    });
    const changes = diffDescriptions(
      describe(PRODUCTION_AUDIT_COLUMNS, before),
      describe(PRODUCTION_AUDIT_COLUMNS, after),
    );
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "productionOrder",
      entityId: id,
      entityLabel: productionLabel(after),
      summary: `生産計画「${productionLabel(after)}」を変更しました`,
      changes,
    });
  });
}

/** 担当の部署・責任者・作業者と、作業の注意点を変える。製造指示を発行したあとも、完成するまで変えられる */
export async function assignProductionOrder(
  context: ServiceContext,
  target: Target,
  { operations, ...header }: AssignmentInput,
) {
  await db.$transaction(async (tx) => {
    const before = await findForUpdate(tx, target);
    assertStatus(before.status, ["PLANNED", "RELEASED", "IN_PROGRESS", "INSPECTION"], "完成か取消のあとは、担当を変更できません。");
    if (header.managerId && header.managerId !== before.managerId) {
      await assertEmployed(tx, context, header.managerId, "managerId");
    }
    for (const [index, input] of operations.entries()) {
      const operation = before.operations.find((row) => row.id === input.operationId);
      if (!operation) throw new BusinessError("製造指示の工程が変更されています。画面を再読み込みしてください。");
      if (operation.isOutsourced && input.assigneeId) {
        const message = "外注する工程には、担当者を決められません";
        throw new BusinessError(`${message}。`, { [`operations.${index}.assigneeId`]: message });
      }
      if (input.assigneeId && input.assigneeId !== operation.assigneeId) {
        await assertEmployed(tx, context, input.assigneeId, `operations.${index}.assigneeId`);
      }
      await tx.productionOrderOperation.update({
        where: { id: operation.id },
        data: { assigneeId: input.assigneeId, notes: input.notes },
      });
    }
    const after = await tx.productionOrder.update({
      where: { id: before.id },
      data: { ...header, version: { increment: 1 } },
      include: productionOrderInclude,
    });
    const describeAll = (row: ProductionOrderDetail) => ({
      ...describe(PRODUCTION_AUDIT_COLUMNS, row),
      ...describeAssignees(row),
    });
    const changes = diffDescriptions(describeAll(before), describeAll(after));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "productionOrder",
      entityId: after.id,
      entityLabel: productionLabel(after),
      summary: `製造指示「${productionLabel(after)}」の担当と注意点を変更しました`,
      changes,
    });
    if (after.status === "PLANNED") return;
    const added = after.operations.filter(
      (row) => row.assigneeId && row.assigneeId !== before.operations.find((old) => old.id === row.id)?.assigneeId,
    );
    await notifyAssignees(tx, context, after, added);
  });
}

/** 担当になった人に、作業する工程を知らせる */
async function notifyAssignees(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  order: ProductionOrderDetail,
  operations: ProductionOrderDetail["operations"],
): Promise<string[]> {
  const users = await tx.user.findMany({
    where: { isActive: true, employeeId: { in: operations.flatMap((row) => row.assigneeId ?? []) } },
    select: { id: true, employeeId: true },
  });
  const recipients = users.filter((row) => row.id !== context.actor?.id);
  for (const user of recipients) {
    const names = operations.filter((row) => row.assigneeId === user.employeeId).map((row) => row.process.name);
    await notify(tx, context, [user.id], {
      category: "ASSIGNMENT",
      title: "工程の担当になりました",
      body: `${productionLabel(order)}: ${names.join("、")}`,
      href: `/production-orders/${order.id}`,
    });
  }
  return recipients.map((row) => row.id);
}

async function findForUpdate(tx: Prisma.TransactionClient, { id, version }: Target) {
  await lockRow(tx, "production_orders", id, version);
  return tx.productionOrder.findUniqueOrThrow({ where: { id }, include: productionOrderInclude });
}

type Transition = {
  from: readonly ProductionOrderStatus[];
  to: ProductionOrderStatus;
  invalid: string;
  verb: string;
  data?: Prisma.ProductionOrderUncheckedUpdateInput;
  details?: Record<string, string>;
};

export async function transitionProduction(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  row: { id: string; number: string; status: ProductionOrderStatus; item: { name: string } },
  options: Transition,
) {
  assertStatus(row.status, options.from, options.invalid);
  await tx.productionOrder.update({
    where: { id: row.id },
    data: { ...options.data, status: options.to, version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: "productionOrder",
    entityId: row.id,
    label: productionLabel(row),
    summary: `製造指示「${productionLabel(row)}」を${options.verb}`,
    before: PRODUCTION_STATUS[row.status].label,
    after: PRODUCTION_STATUS[options.to].label,
    details: options.details,
  });
}

export async function releaseProductionOrder(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    await transitionProduction(tx, context, row, {
      from: ["PLANNED"],
      to: "RELEASED",
      invalid: "計画の状態のときだけ、製造指示を発行できます。",
      verb: "発行しました",
      data: { releasedAt: nowOf(context), releasedById: context.actor?.id ?? null },
    });
    const notified = await notifyAssignees(tx, context, row, row.operations);
    // 担当を決めていない工程があれば、現場の全員に知らせる
    if (row.operations.every((operation) => operation.isOutsourced || operation.assigneeId)) return;
    const workers = await usersWithPermission(tx, "workLogs.edit");
    await notify(
      tx,
      context,
      workers.filter((id) => id !== context.actor?.id && !notified.includes(id)),
      {
        category: "PRODUCTION",
        title: "製造指示が発行されました",
        body: productionLabel(row),
        href: `/production-orders/${row.id}`,
      },
    );
  });
}

/** 出庫や作業、外注の発注を始めていないこと */
function assertUntouched(row: ProductionOrderDetail) {
  if (row.materials.some((line) => !line.issuedQuantity.isZero())) {
    throw new BusinessError("材料を出庫しているため、この操作は行えません。先に材料を戻してください。");
  }
  if (row.operations.some((operation) => operation.status !== "PENDING")) {
    throw new BusinessError("作業を始めているため、この操作は行えません。");
  }
  const ordered = row.operations.flatMap((operation) => operation.purchaseOrderLines)[0];
  if (ordered) {
    throw new BusinessError(
      `外注の発注「${ordered.purchaseOrder.number}」があるため、この操作は行えません。先に発注を取り消してください。`,
    );
  }
}

export async function unreleaseProductionOrder(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    const invalid = "指示済の状態のときだけ、計画に戻せます。";
    assertStatus(row.status, ["RELEASED"], invalid);
    assertUntouched(row);
    await transitionProduction(tx, context, row, {
      from: ["RELEASED"],
      to: "PLANNED",
      invalid,
      verb: "計画に戻しました",
      data: { releasedAt: null, releasedById: null },
    });
  });
}

export async function cancelProductionOrder(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    // 完成や中止のあとに、材料を戻すように案内しないため、状態を先に確かめる
    const from = ["PLANNED", "RELEASED"] as const;
    const invalid = "製造を始める前だけ取り消せます。";
    assertStatus(row.status, from, invalid);
    assertUntouched(row);
    await transitionProduction(tx, context, row, {
      from,
      to: "CANCELLED",
      invalid,
      verb: "取り消しました",
      data: { cancelReason: reason },
      details: { 取消理由: reason },
    });
    await closeShortageRequests(tx, context, row, reason);
  });
}

/**
 * 取り消した製造指示のために出した、部材の購買依頼を終わらせる。
 * まだ発注していない依頼は取り消し、一部を発注した依頼は残りを打ち切る。発注したものは、発注の画面で扱う。
 */
async function closeShortageRequests(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  order: ProductionOrderDetail,
  reason: string,
) {
  const requests = await tx.purchaseRequest.findMany({
    where: { productionOrderId: order.id, status: { in: ["DRAFT", "PENDING", "APPROVED"] } },
    select: { id: true },
  });
  for (const { id } of requests) {
    await lockRow(tx, "purchase_requests", id);
    const request = await tx.purchaseRequest.findUniqueOrThrow({ where: { id }, include: purchaseRequestInclude });
    const ordered = request.lines.filter(activeOrderLine).length;
    if (ordered === request.lines.length) continue;
    const to = ordered === 0 ? "CANCELLED" : "CLOSED";
    const closeReason = `製造指示「${order.number}」の取消: ${reason}`.slice(0, 500);
    await tx.purchaseRequest.update({
      where: { id },
      data: { status: to, closeReason, version: { increment: 1 } },
    });
    const label = `${request.number} ${request.purpose}`;
    await auditStatusChange(tx, context, {
      entityType: "purchaseRequest",
      entityId: id,
      label,
      summary: `購買依頼「${label}」を${to === "CANCELLED" ? "取り消しました" : "打ち切りました"}`,
      before: PURCHASE_REQUEST_STATUS_LABELS[request.status],
      after: PURCHASE_REQUEST_STATUS_LABELS[to],
      details: { 理由: closeReason },
    });
  }
}

/**
 * 始めた製造を途中でやめる。かかった原価は残し、完成品は入庫しない。
 * 受注のための生産だった場合は、もう一度手配が必要な状態に戻る。
 */
export async function abortProductionOrder(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    const running = await tx.workLog.findFirst({
      where: { operation: { productionOrderId: row.id }, minutes: null, cancelledAt: null },
      include: { employee: { select: { name: true } } },
    });
    if (running) throw new BusinessError(`${running.employee.name}さんが作業中です。作業を終了してから中止してください。`);
    const ordered = row.operations
      .flatMap((operation) => operation.purchaseOrderLines)
      .find((line) => line.purchaseOrder.status !== "COMPLETED");
    if (ordered) {
      throw new BusinessError(
        `外注の発注「${ordered.purchaseOrder.number}」が終わっていません。先に発注を取り消すか、入荷を登録してください。`,
      );
    }
    const inspection = await tx.inspection.findFirst({
      where: { productionOrderId: row.id, status: { in: ["DRAFT", "PENDING"] } },
    });
    if (inspection) throw new BusinessError(`検査「${inspection.number}」が終わっていません。先に検査を取り消してください。`);
    await transitionProduction(tx, context, row, {
      from: ["IN_PROGRESS", "INSPECTION"],
      to: "CANCELLED",
      invalid: "製造中か検査待ちのときだけ、中止できます。",
      verb: "途中で中止しました",
      data: { cancelReason: reason },
      details: { 中止の理由: reason },
    });
    await confirmProductionCost(tx, context, row.id);
  });
}

/** 受注明細を、生産せずに在庫から出荷するかどうか */
export async function setLineFromStock(context: ServiceContext, lineId: string, fromStock: boolean) {
  await db.$transaction(async (tx) => {
    const found = await tx.salesOrderLine.findUnique({ where: { id: lineId } });
    if (!found) throw new BusinessError("対象の受注明細が見つかりません。");
    await lockRow(tx, "sales_orders", found.salesOrderId);
    const line = await tx.salesOrderLine.findUniqueOrThrow({
      where: { id: lineId },
      include: { salesOrder: true, productionOrders: { where: { status: { not: "CANCELLED" } } } },
    });
    assertStatus(line.salesOrder.status, ["CONFIRMED"], "確定した受注だけ手配できます。");
    if (fromStock && line.productionOrders.length > 0) {
      throw new BusinessError("生産を計画しているため、在庫からの出荷には変えられません。先に計画を取り消してください。");
    }
    if (line.fromStock === fromStock) return;
    await tx.salesOrderLine.update({ where: { id: lineId }, data: { fromStock } });
    const label = `${line.salesOrder.number} ${line.salesOrder.subject}`;
    const method = (value: boolean) => (value ? "在庫から出荷" : "生産");
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "salesOrder",
      entityId: line.salesOrderId,
      entityLabel: label,
      summary: `受注「${label}」の明細${line.lineNumber}を「${method(fromStock)}」で手配することにしました`,
      changes: { [`明細${line.lineNumber}の手配`]: { before: method(!fromStock), after: method(fromStock) } },
    });
  });
}
