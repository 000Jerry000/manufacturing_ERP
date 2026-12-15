import "server-only";
import { stepAmount } from "@/features/process-steps/calculation";
import { toStepValues } from "@/features/process-steps/queries";
import { processStepSchema } from "@/features/process-steps/schema";
import { loadStepProcesses } from "@/features/process-steps/service";
import { QUOTATION_AUDIT_COLUMNS } from "@/features/quotations/columns";
import { type QuotationDetail, quotationInclude } from "@/features/quotations/queries";
import {
  EDITABLE_QUOTATION_STATUSES,
  OFFERED_QUOTATION_STATUSES,
  QUOTATION_STATUS,
  type QuotationInput,
} from "@/features/quotations/schema";
import { loadFlowSetting } from "@/features/settings/service";
import type { Prisma } from "@/generated/prisma/client";
import type { QuotationStatus } from "@/generated/prisma/enums";
import { describe, diffDescriptions, removedDescription } from "@/lib/audit";
import { businessToday, formatDate, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { summarizeTax } from "@/lib/money";
import {
  assertNotSelfApproval,
  assertStatus,
  notifyApprovers,
  notifyRequester,
} from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, nowOf, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";
import {
  auditStatusChange,
  describeLines,
  resolveSalesLines,
  withRemovedLabels,
} from "@/server/documents";
import { lockRow } from "@/server/locks";
import { nextDocumentNumber } from "@/server/numbering";

type Target = { id: string; version: number };

const labelOf = (row: { number: string; subject: string }) => `${row.number} ${row.subject}`;
const hrefOf = (id: string) => `/quotations/${id}`;

const describeQuotation = (row: QuotationDetail) => ({
  ...describe(QUOTATION_AUDIT_COLUMNS, row),
  ...describeLines(row.lines),
  ...Object.fromEntries(
    row.lines
      .filter((line) => line.processes.length > 0)
      .map((line) => [`明細${line.lineNumber}の計算`, describeCalculation(line)]),
  ),
});

const describeCalculation = (line: QuotationDetail["lines"][number]) =>
  [
    ...line.processes.map(
      (step) => `${step.process.name}${step.isOutsourced ? "(外注)" : ""} ${formatYen(step.amount)}`,
    ),
    `材料費 ${line.materialUnitCost}円/${line.unit}`,
    `管理費と利益 ${line.profitRate}%`,
  ].join(" / ");

/** 見積の計算に使った工程を確かめ、金額を付けて保存できる形にする */
async function resolveSteps(
  tx: Prisma.TransactionClient,
  { processes, quantity }: QuotationInput["lines"][number],
  index: number,
  current?: QuotationDetail,
) {
  const used = current?.lines.flatMap((line) => line.processes) ?? [];
  await loadStepProcesses(tx, processes, {
    path: `lines.${index}.processes`,
    prefix: `${index + 1}行目の`,
    used,
  });
  return processes.map((step, position) => ({
    sequence: position + 1,
    processId: step.processId,
    isOutsourced: step.isOutsourced,
    supplierId: step.supplierId,
    setupMinutes: step.setupMinutes,
    runMinutes: step.runMinutes,
    hourlyRate: step.hourlyRate,
    outsourceUnitPrice: step.outsourceUnitPrice,
    outsourceDays: step.outsourceDays,
    amount: stepAmount(step, quantity).toString(),
    notes: step.notes,
  }));
}

async function buildData(
  tx: Prisma.TransactionClient,
  input: QuotationInput,
  current?: QuotationDetail,
) {
  const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
  if (!customer || (!customer.isActive && customer.id !== current?.customerId)) {
    const message = "取引中の得意先を選択してください。";
    throw new BusinessError(message, { customerId: message });
  }
  const { lines, inquiryDate, issueDate, validUntil, ...fields } = input;
  const resolved = await resolveSalesLines(tx, lines, {
    customerId: customer.id,
    currentItemIds: current?.lines.map((line) => line.itemId),
  });
  const steps: Awaited<ReturnType<typeof resolveSteps>>[] = [];
  for (const [index, line] of lines.entries()) steps.push(await resolveSteps(tx, line, index, current));
  const tax = summarizeTax(
    resolved.map((row) => row.data),
    customer.taxRounding,
  );
  return {
    header: {
      ...fields,
      inquiryDate: inquiryDate && fromIsoDate(inquiryDate),
      issueDate: fromIsoDate(issueDate),
      validUntil: fromIsoDate(validUntil),
      taxRounding: customer.taxRounding,
      subtotal: tax.subtotal.toString(),
      taxAmount: tax.taxAmount.toString(),
      totalAmount: tax.totalAmount.toString(),
    },
    lines: resolved.map(({ line, data, standardCost }, index) => ({
      ...data,
      standardCost,
      materialUnitCost: line.materialUnitCost,
      profitRate: line.profitRate,
      processes: { create: steps[index]! },
    })),
  };
}

export async function createQuotation(context: ServiceContext, input: QuotationInput) {
  return db.$transaction(async (tx) => {
    const { header, lines } = await buildData(tx, input);
    const row = await tx.quotation.create({
      data: {
        ...header,
        number: await nextDocumentNumber(tx, "Q", input.issueDate),
        createdAt: context.now,
        createdById: context.actor?.id,
        lines: { create: lines },
      },
      include: quotationInclude,
    });
    await writeAudit(tx, context, {
      action: "CREATE",
      entityType: "quotation",
      entityId: row.id,
      entityLabel: labelOf(row),
      summary: `見積「${labelOf(row)}」を登録しました`,
      changes: diffDescriptions({}, describeQuotation(row)),
    });
    return { id: row.id, number: row.number };
  });
}

export async function updateQuotation(
  context: ServiceContext,
  { id, version }: Target,
  input: QuotationInput,
) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "quotations", id, version);
    const before = await tx.quotation.findUniqueOrThrow({ where: { id }, include: quotationInclude });
    assertStatus(before.status, EDITABLE_QUOTATION_STATUSES, "作成中か差戻しの見積だけ編集できます。");
    const { header, lines } = await buildData(tx, input, before);
    await tx.quotationLine.deleteMany({ where: { quotationId: id } });
    const after = await tx.quotation.update({
      where: { id },
      data: { ...header, version: { increment: 1 }, lines: { create: lines } },
      include: quotationInclude,
    });
    const beforeText = describeQuotation(before);
    const changes = diffDescriptions(beforeText, withRemovedLabels(beforeText, describeQuotation(after)));
    if (Object.keys(changes).length === 0) return;
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "quotation",
      entityId: id,
      entityLabel: labelOf(after),
      summary: `見積「${labelOf(after)}」を変更しました`,
      changes,
    });
  });
}

export async function removeQuotation(context: ServiceContext, { id, version }: Target) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "quotations", id, version);
    const row = await tx.quotation.findUniqueOrThrow({ where: { id }, include: quotationInclude });
    assertStatus(row.status, EDITABLE_QUOTATION_STATUSES, "作成中か差戻しの見積だけ削除できます。");
    await tx.quotationLine.deleteMany({ where: { quotationId: id } });
    await tx.quotation.delete({ where: { id } });
    await writeAudit(tx, context, {
      action: "DELETE",
      entityType: "quotation",
      entityId: id,
      entityLabel: labelOf(row),
      summary: `見積「${labelOf(row)}」を削除しました`,
      changes: removedDescription(describeQuotation(row)),
    });
  });
}

type Transition = {
  from: readonly QuotationStatus[];
  to: QuotationStatus;
  /** 「〜できません」の理由として利用者に見せる文 */
  invalid: string;
  /** 監査ログの動詞(承認しました など) */
  verb: string;
  data?: Prisma.QuotationUncheckedUpdateInput;
  details?: Record<string, string>;
  before?: (row: QuotationDetail) => void;
  after?: (tx: Prisma.TransactionClient, row: QuotationDetail) => Promise<void>;
};

async function transition(context: ServiceContext, target: Target, options: Transition) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "quotations", target.id, target.version);
    const row = await tx.quotation.findUniqueOrThrow({
      where: { id: target.id },
      include: quotationInclude,
    });
    assertStatus(row.status, options.from, options.invalid);
    options.before?.(row);
    await tx.quotation.update({
      where: { id: row.id },
      data: { ...options.data, status: options.to, version: { increment: 1 } },
    });
    await auditStatusChange(tx, context, {
      entityType: "quotation",
      entityId: row.id,
      label: labelOf(row),
      summary: `見積「${labelOf(row)}」を${options.verb}`,
      before: QUOTATION_STATUS[row.status].label,
      after: QUOTATION_STATUS[options.to].label,
      details: options.details,
    });
    await options.after?.(tx, row);
  });
}

/** 期限の切れた見積を、得意先に渡せる状態にしない */
function assertValid(context: ServiceContext, row: QuotationDetail, advice: string) {
  if (toIsoDate(row.validUntil) >= businessToday(nowOf(context))) return;
  throw new BusinessError(`有効期限(${formatDate(row.validUntil)})を過ぎています。${advice}`);
}

export async function requestQuotationApproval(context: ServiceContext, target: Target) {
  await transition(context, target, {
    from: EDITABLE_QUOTATION_STATUSES,
    to: "PENDING",
    invalid: "作成中か差戻しの見積だけ承認を申請できます。",
    verb: "承認申請しました",
    data: { requestedById: context.actor?.id ?? null, rejectionReason: "" },
    before: (row) => assertValid(context, row, "編集して、有効期限を見直してから申請してください。"),
    after: (tx, row) =>
      notifyApprovers(tx, context, "quotations.approve", {
        title: "見積の承認依頼があります",
        body: `${labelOf(row)}(${row.customer.name}、${formatYen(row.totalAmount)})`,
        href: hrefOf(row.id),
      }),
  });
}

/** 承認を使わない設定のとき、作成した人がそのまま確定し、得意先に渡せるようにする */
export async function confirmQuotation(context: ServiceContext, target: Target) {
  const { requiresQuotationApproval } = await loadFlowSetting(db);
  if (requiresQuotationApproval) throw new BusinessError("見積の承認が必要です。承認を申請してください。");
  await transition(context, target, {
    from: EDITABLE_QUOTATION_STATUSES,
    to: "APPROVED",
    invalid: "作成中か差戻しの見積だけ確定できます。",
    verb: "確定しました",
    data: { approvedById: context.actor?.id ?? null, approvedAt: nowOf(context), rejectionReason: "" },
    before: (row) => assertValid(context, row, "編集して、有効期限を見直してから確定してください。"),
  });
}

export async function withdrawQuotation(context: ServiceContext, target: Target) {
  await transition(context, target, {
    from: ["PENDING"],
    to: "DRAFT",
    invalid: "承認待ちの見積だけ申請を取り下げられます。",
    verb: "申請取り下げしました",
    data: { requestedById: null },
  });
}

export async function approveQuotation(context: ServiceContext, target: Target) {
  await transition(context, target, {
    from: ["PENDING"],
    to: "APPROVED",
    invalid: "承認待ちの見積だけ承認できます。",
    verb: "承認しました",
    data: { approvedById: context.actor?.id ?? null, approvedAt: nowOf(context) },
    before: (row) => {
      assertNotSelfApproval(context, row.requestedById);
      assertValid(context, row, "差し戻して、有効期限の見直しを依頼してください。");
    },
    after: (tx, row) =>
      notifyRequester(tx, context, row.requestedById, {
        title: "見積が承認されました",
        body: labelOf(row),
        href: hrefOf(row.id),
      }),
  });
}

/** 申請者に返す。内容を直せば、もう一度申請できる */
export async function rejectQuotation(context: ServiceContext, target: Target, reason: string) {
  await transition(context, target, {
    from: ["PENDING"],
    to: "REJECTED",
    invalid: "承認待ちの見積だけ差し戻せます。",
    verb: "差し戻しました",
    data: { rejectionReason: reason },
    details: { 差し戻し理由: reason },
    after: (tx, row) =>
      notifyRequester(tx, context, row.requestedById, {
        title: "見積が差し戻されました",
        body: `${labelOf(row)} 理由: ${reason}`.slice(0, 500),
        href: hrefOf(row.id),
      }),
  });
}

export async function submitQuotation(context: ServiceContext, target: Target, submittedOn: string) {
  await transition(context, target, {
    from: ["APPROVED"],
    to: "SUBMITTED",
    invalid: "承認済の見積だけ提出済にできます。",
    verb: "得意先へ提出しました",
    data: { submittedOn: fromIsoDate(submittedOn) },
    details: { 提出日: submittedOn },
    before: (row) => {
      if (submittedOn <= toIsoDate(row.validUntil)) return;
      throw new BusinessError(
        `提出日が、有効期限(${formatDate(row.validUntil)})を過ぎています。作成中に戻して、有効期限を見直してください。`,
      );
    },
  });
}

export async function loseQuotation(context: ServiceContext, target: Target, reason: string) {
  await transition(context, target, {
    from: OFFERED_QUOTATION_STATUSES,
    to: "LOST",
    invalid: "承認済または提出済の見積だけ失注にできます。",
    verb: "失注にしました",
    data: { lostReason: reason },
    details: { 失注理由: reason },
  });
}

/** 条件を見直して再提出するとき。承認からやり直す */
export async function reopenQuotation(context: ServiceContext, target: Target) {
  await transition(context, target, {
    from: [...OFFERED_QUOTATION_STATUSES, "LOST"],
    to: "DRAFT",
    invalid: "この見積は作成中に戻せません。",
    verb: "作成中に戻しました",
    data: {
      approvedById: null,
      approvedAt: null,
      requestedById: null,
      submittedOn: null,
      lostReason: "",
    },
  });
}

/** 登録済みの見積を、今日の日付の新しい見積として複製する */
export async function duplicateQuotation(context: ServiceContext, id: string) {
  const source = await db.quotation.findUnique({ where: { id }, include: quotationInclude });
  if (!source) throw new BusinessError("複製する見積が見つかりません。");
  const today = fromIsoDate(businessToday());
  const validDays = source.validUntil.getTime() - source.issueDate.getTime();
  return createQuotation(context, {
    customerId: source.customerId,
    salesRepId: source.salesRepId,
    subject: source.subject,
    inquiryDate: null,
    inquiryNotes: "",
    issueDate: toIsoDate(today),
    validUntil: toIsoDate(new Date(today.getTime() + validDays)),
    deliveryTerms: source.deliveryTerms,
    deliveryPlace: source.deliveryPlace,
    paymentTerms: source.paymentTerms,
    notes: source.notes,
    internalNotes: source.internalNotes,
    lines: source.lines.map((line) => ({
      itemId: line.itemId,
      name: line.name,
      specification: line.specification,
      quantity: line.quantity.toString(),
      unit: line.unit as QuotationInput["lines"][number]["unit"],
      unitPrice: line.unitPrice.toString(),
      discountRate: line.discountRate.toString(),
      taxRate: line.taxRate,
      dueDate: "",
      notes: line.notes,
      processes: line.processes.map((step) => processStepSchema.parse(toStepValues(step))),
      materialUnitCost: line.materialUnitCost.toString(),
      profitRate: line.profitRate.toString(),
    })),
  });
}
