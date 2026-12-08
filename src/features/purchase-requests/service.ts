import "server-only";
import { loadCalendar } from "@/features/calendar/service";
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
import { getSuggestions } from "@/features/replenishment/queries";
import type { ReorderLine } from "@/features/replenishment/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { PurchaseRequestSource, PurchaseRequestStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { EMPTY_LINE } from "@/lib/document-lines";
import { businessToday, fromIsoDate } from "@/lib/format";
import { lineAmount, sum } from "@/lib/money";
import { assertNotSelfApproval, assertStatus, notifyApprovers, notifyRequester } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { assertLineQuantity, auditStatusChange, describeLines, withRemovedLabels } from "@/server/documents";
import { lockRow } from "@/server/locks";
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
  source: PurchaseRequestSource,
) {
  const { header, lines } = await buildData(tx, input);
  const row = await tx.purchaseRequest.create({
    data: {
      ...header,
      source,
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
  db.$transaction((tx) => createIn(tx, context, input, "MANUAL"));

/** 手配の提案で選んだ材料を、1 件の購買依頼にする。希望納期は、安全在庫を保てる日にする */
export async function requestReorder(context: ServiceContext, reorder: ReorderLine[]) {
  return db.$transaction(async (tx) => {
    const today = businessToday(nowOf(context));
    const itemIds = reorder.map((line) => line.itemId);
    const suggestions = await getSuggestions(tx, { today, itemIds });
    const materials = await tx.material.findMany({
      where: { itemId: { in: itemIds } },
      include: { item: true, defaultSupplier: true },
    });
    const calendar = await loadCalendar(tx);
    const user = context.actor
      ? await tx.user.findUnique({ where: { id: context.actor.id }, include: { employee: true } })
      : null;
    const lines = reorder.map(({ itemId, quantity }) => {
      const material = materials.find((row) => row.itemId === itemId);
      if (!material) throw new BusinessError("選択した材料が見つかりません。画面を再読み込みしてください。");
      const suggestion = suggestions.find((row) => row.position.itemId === itemId);
      return {
        ...EMPTY_LINE,
        itemId,
        specification: suggestion?.specification ?? "",
        quantity,
        unit: material.item.unit,
        dueDate: suggestion?.dueDate ?? calendar.shift(today, material.item.leadTimeDays),
        supplierId: material.defaultSupplier?.isActive ? material.defaultSupplier.id : "",
      };
    });
    const input = purchaseRequestSchema.parse({
      requestDate: today,
      departmentId: user?.employee?.departmentId ?? "",
      purpose: "発注点を下回る材料の補充",
      notes: "",
      lines,
    });
    return createIn(tx, context, input, "REORDER");
  });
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
