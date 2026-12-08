import "server-only";
import { loadCalendar } from "@/features/calendar/service";
import { materialSpecification } from "@/features/lookup/options";
import { checkMaterials, remainingMaterials } from "@/features/production/availability";
import { OPEN_PRODUCTION_STATUSES } from "@/features/production/schema";
import { productionLabel } from "@/features/production/service";
import { PURCHASE_REQUEST_AUDIT_COLUMNS } from "@/features/purchase-requests/columns";
import {
  type PurchaseRequestDetail,
  activeOrderLine,
  purchaseRequestInclude,
} from "@/features/purchase-requests/queries";
import {
  PURCHASE_REQUEST_STATUS_LABELS,
  type PurchaseRequestInput,
  purchaseRequestSchema,
} from "@/features/purchase-requests/schema";
import { roundUpToLot } from "@/features/replenishment/calc";
import type { ReorderLine } from "@/features/replenishment/schema";
import { claimSuggestions } from "@/features/replenishment/service";
import type { Prisma } from "@/generated/prisma/client";
import type { PurchaseRequestStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { EMPTY_LINE } from "@/lib/document-lines";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { lineAmount, sum, toDecimal } from "@/lib/money";
import { assertNotSelfApproval, assertStatus, notifyApprovers, notifyRequester } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { assertLineQuantity, auditStatusChange, describeLines, withRemovedLabels } from "@/server/documents";
import { lockItemsForReorder, lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";

type Target = { id: string; version: number };

const labelOf = (row: { number: string; purpose: string }) => `${row.number} ${row.purpose}`;
const hrefOf = (id: string) => `/purchase-requests/${id}`;

const describeRequest = (row: PurchaseRequestDetail) => ({
  ...describe(PURCHASE_REQUEST_AUDIT_COLUMNS, row),
  ...describeLines(row.lines.map((line) => ({ ...line, dueDate: line.desiredDate }))),
});

async function buildData(tx: Prisma.TransactionClient, input: PurchaseRequestInput, current?: PurchaseRequestDetail) {
  const { lines: inputLines, requestDate, ...header } = input;
  const materials = await tx.material.findMany({
    where: { itemId: { in: inputLines.flatMap((line) => line.itemId ?? []) } },
    include: { item: true },
  });
  const suppliers = await tx.supplier.findMany({
    where: { id: { in: inputLines.flatMap((line) => line.supplierId ?? []) } },
  });
  const lines = inputLines.map(({ dueDate, ...line }, index) => {
    const fail = (message: string, field = "itemId") => {
      throw new BusinessError(`${index + 1}行目: ${message}。`, { [`lines.${index}.${field}`]: message });
    };
    const material = materials.find((row) => row.itemId === line.itemId);
    const supplier = suppliers.find((row) => row.id === line.supplierId);
    const known = current?.lines.filter((row) => row.itemId === line.itemId) ?? [];
    if (line.itemId && !material) fail("選択した材料が見つかりません");
    if (material && !material.item.isActive && known.length === 0) fail("使用停止の材料は選択できません");
    if (material && material.item.unit !== line.unit) fail(`在庫の単位(${material.item.unit})と同じ単位にしてください`);
    if (line.supplierId && !supplier?.isActive && !known.some((row) => row.supplierId === line.supplierId)) {
      fail("取引中の仕入先を選択してください", "supplierId");
    }
    assertLineQuantity(line, index);
    // 単価を見られない人が編集しても、入力済みの見込みを消さない
    const unitPrice =
      line.unitPrice ??
      material?.item.standardCost.toString() ??
      known.find((row) => row.name === line.name)?.unitPrice.toString() ??
      "0";
    return {
      ...line,
      lineNumber: index + 1,
      name: material?.item.name ?? line.name,
      unitPrice,
      amount: lineAmount(line.quantity, unitPrice).toString(),
      desiredDate: fromIsoDate(dueDate),
    };
  });
  return {
    header: {
      ...header,
      requestDate: fromIsoDate(requestDate),
      totalAmount: sum(lines.map((line) => line.amount)).toString(),
    },
    lines,
  };
}

async function createIn(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  input: PurchaseRequestInput,
  origin: { source: "MANUAL" | "REORDER" } | { source: "PRODUCTION"; productionOrderId: string },
) {
  const { header, lines } = await buildData(tx, input);
  const row = await tx.purchaseRequest.create({
    data: {
      ...header,
      ...origin,
      number: await nextDocumentNumber(tx, "PR", input.requestDate),
      createdById: context.actor?.id,
      createdAt: context.now,
      lines: { create: lines },
    },
    include: purchaseRequestInclude,
  });
  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "purchaseRequest",
    entityId: row.id,
    entityLabel: labelOf(row),
    summary: `購買依頼「${labelOf(row)}」を登録しました`,
    changes: diffDescriptions({}, describeRequest(row)),
  });
  return { id: row.id, number: row.number };
}

export const createPurchaseRequest = (context: ServiceContext, input: PurchaseRequestInput) =>
  db.$transaction((tx) => createIn(tx, context, input, { source: "MANUAL" }));

/** 手配の提案で選んだ材料を、1 件の購買依頼にする。希望納期は、安全在庫を保てる日にする */
export async function requestReorder(context: ServiceContext, reorder: ReorderLine[]) {
  return db.$transaction(async (tx) => {
    const { today, lines } = await claimSuggestions(tx, context, reorder);
    const input = purchaseRequestSchema.parse({
      requestDate: today,
      departmentId: await ownDepartmentId(tx, context),
      purpose: "発注点を下回る材料の補充",
      notes: "",
      lines: lines.map(({ material, quantity, suggestion }) => ({
        ...requestLineOf(material, quantity),
        dueDate: suggestion.dueDate,
      })),
    });
    return createIn(tx, context, input, { source: "REORDER" });
  });
}

/**
 * 製造指示の部材のうち、在庫と、手配済みの入荷では足りない材料を、1 件の購買依頼にする。
 * 希望納期は、製造を始める前の稼働日にする。調達日数より早くは届かないため、間に合わない場合は、届く見込みの日にする。
 */
export async function requestShortages(context: ServiceContext, target: Target) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "production_orders", target.id, target.version);
    const order = await tx.productionOrder.findUniqueOrThrow({
      where: { id: target.id },
      include: { item: true, materials: { orderBy: { lineNumber: "asc" } } },
    });
    assertStatus(order.status, OPEN_PRODUCTION_STATUSES, "完成か取消のあとは、部材の購買を依頼できません。");
    const remaining = remainingMaterials(order.materials);
    await lockItemsForReorder(tx, remaining.map((row) => row.itemId));
    const plannedStart = toIsoDate(order.plannedStart);
    const shortages = (await checkMaterials(tx, remaining, { startDate: plannedStart, own: remaining })).filter(
      (row) => row.status === "SHORT",
    );
    if (shortages.length === 0) {
      throw new BusinessError("足りない部材はありません。画面を開いたあとに、ほかの利用者が手配した可能性があります。");
    }
    const materials = await tx.material.findMany({
      where: { itemId: { in: shortages.map((row) => row.itemId) } },
      include: { item: true, defaultSupplier: true },
    });
    if (materials.length === 0) {
      throw new BusinessError("足りないのは、社内で作る半製品だけです。半製品の生産計画を登録してください。");
    }
    const today = businessToday(nowOf(context));
    const calendar = await loadCalendar(tx);
    const wanted = calendar.shift(plannedStart, -1);
    const label = productionLabel(order);
    const input = purchaseRequestSchema.parse({
      requestDate: today,
      departmentId: order.departmentId ?? (await ownDepartmentId(tx, context)),
      purpose: `製造指示 ${label} の部材`.slice(0, 200),
      notes: "",
      lines: shortages.flatMap(({ itemId, shortage }) => {
        const material = materials.find((row) => row.itemId === itemId);
        if (!material) return [];
        const arrival = calendar.shift(today, material.item.leadTimeDays);
        return {
          ...requestLineOf(material, roundUpToLot(toDecimal(shortage), material.orderLot).toString()),
          dueDate: wanted > arrival ? wanted : arrival,
        };
      }),
    });
    return createIn(tx, context, input, { source: "PRODUCTION", productionOrderId: order.id });
  });
}

type MaterialRow = Prisma.MaterialGetPayload<{ include: { item: true; defaultSupplier: true } }>;

/** 材料の登録内容から作る、依頼の明細 */
const requestLineOf = (material: MaterialRow, quantity: string) => ({
  ...EMPTY_LINE,
  itemId: material.itemId,
  specification: materialSpecification(material),
  quantity,
  unit: material.item.unit,
  supplierId: material.defaultSupplier?.isActive ? material.defaultSupplier.id : "",
});

/** 操作している人の部署。利用者が社員に結び付いていなければ空 */
async function ownDepartmentId(tx: Prisma.TransactionClient, context: ServiceContext): Promise<string> {
  if (!context.actor) return "";
  const user = await tx.user.findUnique({ where: { id: context.actor.id }, include: { employee: true } });
  return user?.employee?.departmentId ?? "";
}

async function findForUpdate(tx: Prisma.TransactionClient, { id, version }: Target) {
  await lockRow(tx, "purchase_requests", id, version);
  return tx.purchaseRequest.findUniqueOrThrow({ where: { id }, include: purchaseRequestInclude });
}

export async function updatePurchaseRequest(context: ServiceContext, target: Target, input: PurchaseRequestInput) {
  await db.$transaction(async (tx) => {
    const before = await findForUpdate(tx, target);
    assertStatus(before.status, ["DRAFT"], "作成中の購買依頼だけ編集できます。");
    const { header, lines } = await buildData(tx, input, before);
    await tx.purchaseRequestLine.deleteMany({ where: { purchaseRequestId: before.id } });
    const after = await tx.purchaseRequest.update({
      where: { id: before.id },
      data: { ...header, version: { increment: 1 }, lines: { create: lines } },
      include: purchaseRequestInclude,
    });
    const beforeText = describeRequest(before);
    const changes = diffDescriptions(beforeText, withRemovedLabels(beforeText, describeRequest(after)));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "purchaseRequest",
      entityId: after.id,
      entityLabel: labelOf(after),
      summary: `購買依頼「${labelOf(after)}」を変更しました`,
      changes,
    });
  });
}

export async function removePurchaseRequest(context: ServiceContext, target: Target) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, ["DRAFT"], "作成中の購買依頼だけ削除できます。");
    await tx.purchaseRequestLine.deleteMany({ where: { purchaseRequestId: row.id } });
    await tx.purchaseRequest.delete({ where: { id: row.id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "purchaseRequest",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `購買依頼「${labelOf(row)}」を削除しました`,
      changes: removedDescription(describeRequest(row)),
    });
  });
}

type Transition = {
  from: readonly PurchaseRequestStatus[];
  to: PurchaseRequestStatus;
  invalid: string;
  verb: string;
  data?: Prisma.PurchaseRequestUncheckedUpdateInput;
  details?: Record<string, string>;
  before?: (row: PurchaseRequestDetail) => void;
  after?: (tx: Prisma.TransactionClient, row: PurchaseRequestDetail) => Promise<void>;
};

async function transition(context: ServiceContext, target: Target, options: Transition) {
  await db.$transaction(async (tx) => {
    const row = await findForUpdate(tx, target);
    assertStatus(row.status, options.from, options.invalid);
    options.before?.(row);
    await tx.purchaseRequest.update({
      where: { id: row.id },
      data: { ...options.data, status: options.to, version: { increment: 1 } },
    });
    await auditStatusChange(tx, context, {
      entityType: "purchaseRequest",
      entityId: row.id,
      label: labelOf(row),
      summary: `購買依頼「${labelOf(row)}」を${options.verb}`,
      before: PURCHASE_REQUEST_STATUS_LABELS[row.status],
      after: PURCHASE_REQUEST_STATUS_LABELS[options.to],
      details: options.details,
    });
    await options.after?.(tx, row);
  });
}

export const requestPurchaseRequestApproval = (context: ServiceContext, target: Target) =>
  transition(context, target, {
    from: ["DRAFT"],
    to: "PENDING",
    invalid: "作成中の購買依頼だけ承認を申請できます。",
    verb: "承認申請しました",
    data: { requestedById: context.actor?.id ?? null, rejectionReason: "" },
    after: (tx, row) =>
      notifyApprovers(tx, context, "purchaseRequests.approve", {
        title: "購買依頼の承認依頼があります",
        body: `${labelOf(row)}(${row.lines.length}行)`.slice(0, 500),
        href: hrefOf(row.id),
      }),
  });

export const withdrawPurchaseRequest = (context: ServiceContext, target: Target) =>
  transition(context, target, {
    from: ["PENDING"],
    to: "DRAFT",
    invalid: "承認待ちの購買依頼だけ申請を取り下げられます。",
    verb: "申請取り下げしました",
    data: { requestedById: null },
  });

export const approvePurchaseRequest = (context: ServiceContext, target: Target) =>
  transition(context, target, {
    from: ["PENDING"],
    to: "APPROVED",
    invalid: "承認待ちの購買依頼だけ承認できます。",
    verb: "承認しました",
    data: { approvedById: context.actor?.id ?? null, approvedAt: nowOf(context) },
    before: (row) => assertNotSelfApproval(context, row.requestedById),
    after: async (tx, row) => {
      await notifyRequester(tx, context, row.requestedById, {
        title: "購買依頼が承認されました",
        body: labelOf(row),
        href: hrefOf(row.id),
      });
      // 購買の担当者に、発注できるようになったことを知らせる
      await notifyApprovers(tx, context, "purchaseOrders.edit", {
        category: "PURCHASING",
        title: "発注を待っている購買依頼があります",
        body: labelOf(row),
        href: `/purchase-requests/waiting?q=${row.number}`,
      });
    },
  });

export const rejectPurchaseRequest = (context: ServiceContext, target: Target, reason: string) =>
  transition(context, target, {
    from: ["PENDING"],
    to: "DRAFT",
    invalid: "承認待ちの購買依頼だけ差し戻せます。",
    verb: "差し戻しました",
    data: { rejectionReason: reason },
    details: { 差し戻し理由: reason },
    after: (tx, row) =>
      notifyRequester(tx, context, row.requestedById, {
        title: "購買依頼が差し戻されました",
        body: `${labelOf(row)} 理由: ${reason}`.slice(0, 500),
        href: hrefOf(row.id),
      }),
  });

export const cancelPurchaseRequest = (context: ServiceContext, target: Target, reason: string) =>
  transition(context, target, {
    from: ["PENDING", "APPROVED"],
    to: "CANCELLED",
    invalid: "承認待ちと承認済の購買依頼だけ取り消せます。",
    verb: "取り消しました",
    data: { closeReason: reason },
    details: { 取消理由: reason },
    before: (row) => {
      const ordered = row.lines.map(activeOrderLine).find(Boolean);
      if (ordered) {
        throw new BusinessError(
          `発注「${ordered.purchaseOrder.number}」を作成しているため取り消せません。残りが不要な場合は、打ち切ってください。`,
        );
      }
    },
  });

/** まだ発注していない明細を、発注しないことにする */
export const closePurchaseRequest = (context: ServiceContext, target: Target, reason: string) =>
  transition(context, target, {
    from: ["APPROVED"],
    to: "CLOSED",
    invalid: "承認済の購買依頼だけ打ち切れます。",
    verb: "打ち切りました",
    data: { closeReason: reason },
    details: { 打ち切りの理由: reason },
    before: (row) => {
      const ordered = row.lines.filter(activeOrderLine).length;
      if (ordered === 0) throw new BusinessError("まだ発注していません。不要な場合は、依頼を取り消してください。");
      if (ordered === row.lines.length) throw new BusinessError("すべての明細を発注しているため、打ち切る明細がありません。");
    },
  });
