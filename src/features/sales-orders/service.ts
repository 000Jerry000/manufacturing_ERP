import "server-only";
import { SALES_ORDER_AUDIT_COLUMNS } from "@/features/sales-orders/columns";
import { exceedsCredit, getCreditStatus } from "@/features/sales-orders/credit";
import { type SalesOrderDetail, salesOrderInclude } from "@/features/sales-orders/queries";
import { type SalesOrderInput, salesOrderStatusOf } from "@/features/sales-orders/schema";
import { notify } from "@/features/notifications/service";
import { findOrCreateQuotedProduct } from "@/features/products/service";
import { OFFERED_QUOTATION_STATUSES, QUOTATION_STATUS } from "@/features/quotations/schema";
import { loadFlowSetting } from "@/features/settings/service";
import type { Prisma } from "@/generated/prisma/client";
import type { SalesOrderStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { formatDate, formatDecimal, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { summarizeTax } from "@/lib/money";
import {
  assertNotSelfApproval,
  assertStatus,
  notifyApprovers,
  notifyRequester,
  usersWithPermission,
} from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, nowOf, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import { auditStatusChange, describeLines, resolveSalesLines, withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";

type Target = { id: string; version: number };

const labelOf = (row: { number: string; subject: string }) => `${row.number} ${row.subject}`;
const hrefOf = (id: string) => `/sales-orders/${id}`;

const describeOrder = (row: SalesOrderDetail) => ({
  ...describe(SALES_ORDER_AUDIT_COLUMNS, row),
  ...describeLines(row.lines),
});

/**
 * 見積の明細との結び付きを確かめ、製品マスタにない新規品を登録する。
 * ほかの見積の明細や、見積と違う製品に変えた行では、結び付きを外す。工程は、製品に登録したものを使う。
 */
async function resolveQuotedLines(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  customerId: string,
  lines: SalesOrderInput["lines"],
  quotationId: string | null,
) {
  const quoted = quotationId ? await tx.quotationLine.findMany({ where: { quotationId } }) : [];
  const resolved = [];
  for (const [index, line] of lines.entries()) {
    const source = quoted.find((row) => row.id === line.quotationLineId);
    const isSame = source && (!source.itemId || source.itemId === line.itemId);
    if (!line.itemId && (!source || source.itemId)) {
      const message = "製品を選択してください";
      throw new BusinessError(`${index + 1}行目: ${message}。`, { [`lines.${index}.itemId`]: message });
    }
    const itemId =
      line.itemId ??
      (await findOrCreateQuotedProduct(tx, context, customerId, {
        name: line.name,
        // 図番の欄には、図番と仕様のどちらも入力できる。図番に入りきらないものは、仕様とみなす
        drawingNumber: line.specification.length <= 50 ? line.specification : "",
        unit: line.unit,
        standardPrice: line.unitPrice,
      }));
    resolved.push({ ...line, itemId, quotationLineId: isSame ? source.id : null });
  }
  return resolved;
}

async function buildData(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  input: SalesOrderInput,
  current?: SalesOrderDetail,
) {
  const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
  if (!customer || (!customer.isActive && customer.id !== current?.customerId)) {
    const message = "取引中の得意先を選択してください。";
    throw new BusinessError(message, { customerId: message });
  }
  const { lines: entered, orderDate, ...fields } = input;
  const quotationId = current ? current.quotationId : input.quotationId;
  const lines = await resolveQuotedLines(tx, context, customer.id, entered, quotationId);
  const resolved = await resolveSalesLines(tx, lines, {
    customerId: customer.id,
    currentItemIds: current?.lines.map((line) => line.itemId),
  });
  const tax = summarizeTax(
    resolved.map((row) => row.data),
    customer.taxRounding,
  );
  return {
    header: {
      ...fields,
      orderDate: fromIsoDate(orderDate),
      taxRounding: customer.taxRounding,
      subtotal: tax.subtotal.toString(),
      taxAmount: tax.taxAmount.toString(),
      totalAmount: tax.totalAmount.toString(),
    },
    lines: resolved.map(({ line, data }) => ({
      ...data,
      itemId: line.itemId,
      quotationLineId: line.quotationLineId,
      dueDate: fromIsoDate(line.dueDate),
    })),
  };
}

/** 見積から受注した場合に、見積を「受注」にする */
async function markQuotationOrdered(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  quotationId: string,
  input: SalesOrderInput,
) {
  await lockRow(tx, "quotations", quotationId);
  const quotation = await tx.quotation.findUniqueOrThrow({ where: { id: quotationId } });
  assertStatus(
    quotation.status,
    OFFERED_QUOTATION_STATUSES,
    "受注にできるのは、承認済または提出済の見積だけです。",
  );
  if (toIsoDate(quotation.validUntil) < input.orderDate) {
    const message = `見積の有効期限(${formatDate(quotation.validUntil)})までの受注日を入力するか、見積の有効期限を見直してください。`;
    throw new BusinessError(message, { orderDate: message });
  }
  if (quotation.customerId !== input.customerId) {
    const message = "見積と同じ得意先を選択してください。";
    throw new BusinessError(message, { customerId: message });
  }
  await tx.quotation.update({
    where: { id: quotationId },
    data: {
      status: "ORDERED",
      submittedOn: quotation.submittedOn ?? fromIsoDate(input.orderDate),
      version: { increment: 1 },
    },
  });
  await auditStatusChange(tx, context, {
    entityType: "quotation",
    entityId: quotationId,
    label: labelOf(quotation),
    summary: `見積「${labelOf(quotation)}」を受注にしました`,
    before: QUOTATION_STATUS[quotation.status].label,
    after: QUOTATION_STATUS.ORDERED.label,
  });
}

/** 受注を取り消したときに、見積を受注前の状態へ戻す */
async function releaseQuotation(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  order: Pick<SalesOrderDetail, "number" | "quotationId">,
) {
  if (!order.quotationId) return;
  await lockRow(tx, "quotations", order.quotationId);
  const quotation = await tx.quotation.findUniqueOrThrow({ where: { id: order.quotationId } });
  if (quotation.status !== "ORDERED") return;
  await tx.quotation.update({
    where: { id: quotation.id },
    data: { status: "SUBMITTED", version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: "quotation",
    entityId: quotation.id,
    label: labelOf(quotation),
    summary: `受注「${order.number}」がなくなったため、見積「${labelOf(quotation)}」を提出済に戻しました`,
    before: QUOTATION_STATUS.ORDERED.label,
    after: QUOTATION_STATUS.SUBMITTED.label,
  });
}

export async function createSalesOrder(context: ServiceContext, input: SalesOrderInput) {
  return db.$transaction(async (tx) => {
    if (input.quotationId) await markQuotationOrdered(tx, context, input.quotationId, input);
    const { header, lines } = await buildData(tx, context, input);
    const row = await tx.salesOrder.create({
      data: {
        ...header,
        number: await nextDocumentNumber(tx, "SO", input.orderDate),
        // 登録したあとに設定を変えても、この受注の進め方は変えない
        linksInventory: (await loadFlowSetting(tx)).linksInventory,
        createdAt: context.now,
        createdById: context.actor?.id,
        lines: { create: lines },
      },
      include: salesOrderInclude,
    });
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "salesOrder",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `受注「${labelOf(row)}」を登録しました`,
      changes: diffDescriptions({}, describeOrder(row)),
    });
    return { id: row.id, number: row.number };
  });
}

export async function updateSalesOrder(
  context: ServiceContext,
  { id, version }: Target,
  input: SalesOrderInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "sales_orders", id, version);
    const before = await tx.salesOrder.findUniqueOrThrow({ where: { id }, include: salesOrderInclude });
    assertStatus(before.status, ["DRAFT"], "未確定の受注だけ編集できます。");
    if (before.quotationId && before.customerId !== input.customerId) {
      const message = "見積から登録した受注の得意先は変更できません。";
      throw new BusinessError(message, { customerId: message });
    }
    const { header, lines } = await buildData(tx, context, input, before);
    const cancelled = await tx.productionOrder.findMany({
      where: { salesOrderLine: { salesOrderId: id } },
      select: { id: true, itemId: true },
    });
    await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id } });
    const after = await tx.salesOrder.update({
      where: { id },
      data: {
        ...header,
        // 見積との関係は、登録したときのまま変えない
        quotationId: before.quotationId,
        version: { increment: 1 },
        lines: { create: lines },
      },
      include: salesOrderInclude,
    });
    // 明細は作り直すため、取り消した生産計画から、どの受注のための計画だったかをたどれるように、結び付け直す
    for (const plan of cancelled) {
      const line = after.lines.find((row) => row.itemId === plan.itemId);
      if (line) await tx.productionOrder.update({ where: { id: plan.id }, data: { salesOrderLineId: line.id } });
    }
    const beforeText = describeOrder(before);
    const changes = diffDescriptions(beforeText, withRemovedLabels(beforeText, describeOrder(after)));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "salesOrder",
      entityId: id,
      entityLabel: labelOf(after),
      summary: `受注「${labelOf(after)}」を変更しました`,
      changes,
    });
  });
}

export async function removeSalesOrder(context: ServiceContext, { id, version }: Target) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "sales_orders", id, version);
    const row = await tx.salesOrder.findUniqueOrThrow({ where: { id }, include: salesOrderInclude });
    assertStatus(row.status, ["DRAFT"], "未確定の受注だけ削除できます。確定後は取消にしてください。");
    const plan = await tx.productionOrder.findFirst({ where: { salesOrderLine: { salesOrderId: id } } });
    if (plan) {
      throw new BusinessError(
        `この受注のために作った生産計画「${plan.number}」の記録が残っているため、削除できません。不要な場合は、取消にしてください。`,
      );
    }
    await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id } });
    await tx.salesOrder.delete({ where: { id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "salesOrder",
      entityId: id,
      entityLabel: labelOf(row),
      summary: `受注「${labelOf(row)}」を削除しました`,
      changes: removedDescription(describeOrder(row)),
    });
    await releaseQuotation(tx, context, row);
  });
}

type Transition = {
  from: readonly SalesOrderStatus[];
  to: SalesOrderStatus;
  invalid: string;
  verb: string;
  data?: Prisma.SalesOrderUncheckedUpdateInput;
  details?: Record<string, string>;
};

async function findForTransition(tx: Prisma.TransactionClient, target: Target) {
  await lockRow(tx, "sales_orders", target.id, target.version);
  return tx.salesOrder.findUniqueOrThrow({ where: { id: target.id }, include: salesOrderInclude });
}

async function transition(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  row: SalesOrderDetail,
  options: Transition,
) {
  assertStatus(row.status, options.from, options.invalid);
  await tx.salesOrder.update({
    where: { id: row.id },
    data: { ...options.data, status: options.to, version: { increment: 1 } },
  });
  await auditStatusChange(tx, context, {
    entityType: "salesOrder",
    entityId: row.id,
    label: labelOf(row),
    summary: `受注「${labelOf(row)}」を${options.verb}`,
    before: salesOrderStatusOf(row).label,
    after: salesOrderStatusOf({ ...row, status: options.to }).label,
    details: options.details,
  });
}

/** 生産計画の担当者に、手配できる受注が増えたことを知らせる */
async function notifyPlanners(tx: Prisma.TransactionClient, context: ServiceContext, row: SalesOrderDetail) {
  const planners = await usersWithPermission(tx, "productionPlans.edit");
  await notify(
    tx,
    context,
    planners.filter((id) => id !== context.actor?.id),
    {
      category: "SALES",
      title: "受注が確定しました",
      body: `${labelOf(row)}(${row.customer.name})`,
      href: hrefOf(row.id),
    },
  );
}

/** 受注を確定する。与信限度額を超える場合は、承認者の確認を待つ */
export async function confirmSalesOrder(context: ServiceContext, target: Target) {
  return db.$transaction(async (tx) => {
    const row = await findForTransition(tx, target);
    const invalid = "未確定の受注だけ確定できます。";
    assertStatus(row.status, ["DRAFT"], invalid);
    // 同じ得意先の受注を同時に確定しても限度額を正しく判定できるよう、得意先で直列化する
    await lockRow(tx, "customers", row.customerId);
    const credit = await getCreditStatus(tx, row.customerId);
    if (exceedsCredit(credit, row.totalAmount)) {
      const total = credit.used.add(row.totalAmount.toString());
      await transition(tx, context, row, {
        from: ["DRAFT"],
        to: "PENDING",
        invalid,
        verb: "与信限度額の超過により承認待ちにしました",
        data: { requestedById: context.actor?.id ?? null, rejectionReason: "" },
        details: { 与信限度額: formatYen(credit.limit!), 確定後の使用額: formatYen(total) },
      });
      await notifyApprovers(tx, context, "salesOrders.approve", {
        title: "与信限度額を超える受注の承認依頼があります",
        body: `${labelOf(row)}(${row.customer.name}、限度額 ${formatYen(credit.limit!)} / 確定後 ${formatYen(total)})`,
        href: hrefOf(row.id),
      });
      return { status: "PENDING" as const };
    }
    await transition(tx, context, row, {
      from: ["DRAFT"],
      to: "CONFIRMED",
      invalid,
      verb: "確定しました",
      data: { confirmedAt: nowOf(context), rejectionReason: "" },
    });
    await notifyPlanners(tx, context, row);
    return { status: "CONFIRMED" as const };
  });
}

export async function withdrawSalesOrder(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    await transition(tx, context, await findForTransition(tx, target), {
      from: ["PENDING"],
      to: "DRAFT",
      invalid: "承認待ちの受注だけ申請を取り下げられます。",
      verb: "申請取り下げしました",
      data: { requestedById: null },
    });
  });
}

export async function approveSalesOrder(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForTransition(tx, target);
    assertNotSelfApproval(context, row.requestedById);
    const now = nowOf(context);
    await transition(tx, context, row, {
      from: ["PENDING"],
      to: "CONFIRMED",
      invalid: "承認待ちの受注だけ承認できます。",
      verb: "承認し、確定しました",
      data: { approvedById: context.actor?.id ?? null, approvedAt: now, confirmedAt: now },
    });
    await notifyRequester(tx, context, row.requestedById, {
      title: "受注が承認され、確定しました",
      body: labelOf(row),
      href: hrefOf(row.id),
    });
    await notifyPlanners(tx, context, row);
  });
}

export async function rejectSalesOrder(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForTransition(tx, target);
    await transition(tx, context, row, {
      from: ["PENDING"],
      to: "DRAFT",
      invalid: "承認待ちの受注だけ差し戻せます。",
      verb: "差し戻しました",
      data: { rejectionReason: reason },
      details: { 差し戻し理由: reason },
    });
    await notifyRequester(tx, context, row.requestedById, {
      title: "受注が差し戻されました",
      body: `${labelOf(row)} 理由: ${reason}`.slice(0, 500),
      href: hrefOf(row.id),
    });
  });
}

/** 残りの出荷が不要になったときに、出荷した分だけで受注を完了にする */
export async function closeSalesOrder(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForTransition(tx, target);
    if (row.lines.every((line) => line.shippedQuantity.isZero())) {
      throw new BusinessError("まだ出荷していません。不要になった場合は、受注を取り消してください。");
    }
    const production = await tx.productionOrder.findFirst({
      where: { salesOrderLine: { salesOrderId: row.id }, status: { notIn: ["COMPLETED", "CANCELLED"] } },
    });
    if (production) {
      throw new BusinessError(
        `指示書「${production.number}」が進んでいるため、打ち切れません。先に生産管理で完成させるか、中止してください。`,
      );
    }
    await transition(tx, context, row, {
      from: ["CONFIRMED"],
      to: "COMPLETED",
      invalid: "確定した受注だけ打ち切れます。",
      verb: "残りの出荷を打ち切って完了にしました",
      data: { closeReason: reason },
      details: { 打ち切りの理由: reason },
    });
  });
}

/** 生産や出荷の手配をした受注は、内容を変えられない */
async function assertNotStarted(tx: Prisma.TransactionClient, row: SalesOrderDetail) {
  assertNotShipped(row);
  await assertNoCharges(tx, row);
  const production = await tx.productionOrder.findFirst({
    where: { salesOrderLine: { salesOrderId: row.id }, status: { not: "CANCELLED" } },
  });
  if (!production) return;
  throw new BusinessError(
    production.status === "COMPLETED"
      ? `指示書「${production.number}」が完成しているため、内容を変更できません。不要になった場合は、受注を取り消してください。`
      : `生産計画「${production.number}」があるため、この操作は行えません。先に生産管理で計画を取り消してください。`,
  );
}

function assertNotShipped(row: SalesOrderDetail) {
  if (row.lines.some((line) => !line.shippedQuantity.isZero())) {
    throw new BusinessError("既に出荷しているため、この操作は行えません。");
  }
}

/** 型代などの追加請求を計上した受注は、取り消したり未確定に戻したりできない */
async function assertNoCharges(tx: Prisma.TransactionClient, row: SalesOrderDetail) {
  const charge = await tx.sale.findFirst({
    where: { salesOrderId: row.id, type: "CHARGE", reversesId: null, reversedBy: null },
    orderBy: { number: "asc" },
  });
  if (charge) {
    throw new BusinessError(`追加請求「${charge.number}」を計上しているため、この操作は行えません。先に売上の画面で取り消してください。`);
  }
}

/** 数量や納期の変更を受けたときに、確定を取り消して編集できるようにする */
export async function reopenSalesOrder(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForTransition(tx, target);
    await assertNotStarted(tx, row);
    await transition(tx, context, row, {
      from: ["CONFIRMED"],
      to: "DRAFT",
      invalid: "確定した受注だけ、未確定に戻せます。",
      verb: "未確定に戻しました",
      data: { confirmedAt: null, requestedById: null, approvedById: null, approvedAt: null },
    });
  });
}

/** 完成した製品は、ほかの受注に使える在庫として残す。製造中のものは、先に生産管理で中止するか、完成させる */
export async function cancelSalesOrder(context: ServiceContext, target: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const row = await findForTransition(tx, target);
    assertNotShipped(row);
    await assertNoCharges(tx, row);
    const productions = await tx.productionOrder.findMany({
      where: { salesOrderLine: { salesOrderId: row.id }, status: { not: "CANCELLED" } },
      include: { item: { select: { name: true, unit: true } } },
      orderBy: { number: "asc" },
    });
    const open = productions.find((order) => order.status !== "COMPLETED");
    if (open) {
      throw new BusinessError(
        `生産計画「${open.number}」が進んでいるため、取り消せません。先に生産管理で、計画を取り消すか、製造を中止してください。`,
      );
    }
    await transition(tx, context, row, {
      from: ["DRAFT", "PENDING", "CONFIRMED"],
      to: "CANCELLED",
      invalid: "この受注は取り消せません。",
      verb: "取り消しました",
      data: { cancelReason: reason },
      details: {
        取消理由: reason,
        ...Object.fromEntries(
          productions.map((order) => [
            `在庫に残す製品(${order.number})`,
            `${order.item.name} ${formatDecimal(order.completedQuantity)}${order.item.unit}`,
          ]),
        ),
      },
    });
    await releaseQuotation(tx, context, row);
  });
}
