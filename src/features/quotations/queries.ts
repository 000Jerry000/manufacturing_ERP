import "server-only";
import { quotationProcessInclude } from "@/features/process-steps/queries";
import { OFFERED_QUOTATION_STATUSES, type QuotationListParams } from "@/features/quotations/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で quotations.view を確認してから使うこと */

const listInclude = {
  customer: { select: { id: true, code: true, name: true } },
  salesRep: { select: { id: true, code: true, name: true } },
} satisfies Prisma.QuotationInclude;

export const quotationInclude = {
  customer: { include: { salesRep: { select: { id: true, code: true, name: true, retirementDate: true } } } },
  salesRep: { select: { id: true, code: true, name: true } },
  createdBy: { select: { name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      item: { include: { product: true } },
      processes: {
        orderBy: { sequence: "asc" },
        include: quotationProcessInclude,
      },
    },
  },
  salesOrders: { orderBy: { number: "asc" }, select: { id: true, number: true, subject: true, status: true, linksInventory: true } },
} satisfies Prisma.QuotationInclude;

export type QuotationRow = Prisma.QuotationGetPayload<{
  include: typeof listInclude;
}>;
export type QuotationDetail = Prisma.QuotationGetPayload<{
  include: typeof quotationInclude;
}>;

/** 期限切れの見積は、承認済と提出済に含めない。画面に表示する状態(quotationStatusOf)と合わせる */
function statusWhere(status: QuotationListParams["status"]): Prisma.QuotationWhereInput {
  const today = fromIsoDate(businessToday());
  const offered = { status: { in: [...OFFERED_QUOTATION_STATUSES] } };
  switch (status) {
    case "ALL":
      return {};
    case "OPEN":
      return { OR: [{ status: "PENDING" }, { ...offered, validUntil: { gte: today } }] };
    case "EXPIRED":
      return { ...offered, validUntil: { lt: today } };
    case "APPROVED":
    case "SUBMITTED":
      return { status, validUntil: { gte: today } };
    default:
      return { status };
  }
}

/** 承認を待っているか、得意先の返事を待っている見積 */
export const openQuotations = () => statusWhere("OPEN");

function whereOf({ q, status, from, to }: QuotationListParams): Prisma.QuotationWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { subject: { contains: q, mode: "insensitive" } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
        { customer: { code: { equals: halfWidth, mode: "insensitive" } } },
      ],
    }),
    AND: statusWhere(status),
    issueDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: QuotationListParams): Prisma.QuotationOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listQuotations(params: QuotationListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.quotation.count({ where }),
    db.quotation.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export async function listQuotationsForExport(params: QuotationListParams) {
  return db.quotation.findMany({ where: whereOf(params), include: listInclude, orderBy: orderOf(params) });
}

export async function getQuotation(id: string) {
  return db.quotation.findUnique({ where: { id }, include: quotationInclude });
}
