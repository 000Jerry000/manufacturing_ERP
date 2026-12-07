import "server-only";
import type { QuotationListParams } from "@/features/quotations/schema";
import type { Prisma } from "@/generated/prisma/client";
import { dateRange, pageOf } from "@/server/list-query";
import { db } from "@/server/db";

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
    include: { item: { include: { product: true } } },
  },
  salesOrders: { orderBy: { number: "asc" }, select: { id: true, number: true, subject: true, status: true } },
} satisfies Prisma.QuotationInclude;

export type QuotationRow = Prisma.QuotationGetPayload<{ include: typeof listInclude }>;
export type QuotationDetail = Prisma.QuotationGetPayload<{ include: typeof quotationInclude }>;

function whereOf({ q, status, from, to }: QuotationListParams): Prisma.QuotationWhereInput {
  return {
    ...(q && {
      OR: [
        { number: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { subject: { contains: q, mode: "insensitive" } },
        { customer: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
    ...(status !== "ALL" && { status }),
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
