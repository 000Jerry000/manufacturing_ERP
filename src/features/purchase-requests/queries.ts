import "server-only";
import type {
  PurchaseRequestListParams,
  PurchaseRequestProgress,
  WaitingLineListParams,
} from "@/features/purchase-requests/schema";
import { NOT_ORDERED } from "@/features/replenishment/queries";
import type { Prisma } from "@/generated/prisma/client";
import type { PurchaseOrderStatus, PurchaseRequestStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で purchaseRequests.view を確認してから使うこと。金額の表示には canViewMaterialCost も必要 */

const orderLines = {
  select: {
    id: true,
    quantity: true,
    receivedQuantity: true,
    purchaseOrder: {
      select: { id: true, number: true, status: true, lines: { select: { receivedQuantity: true } } },
    },
  },
  orderBy: { id: "asc" },
} satisfies Prisma.PurchaseRequestLine$orderLinesArgs;

const listInclude = {
  department: { select: { name: true } },
  createdBy: { select: { name: true } },
  lines: { orderBy: { lineNumber: "asc" }, include: { orderLines } },
} satisfies Prisma.PurchaseRequestInclude;

export const purchaseRequestInclude = {
  productionOrder: { select: { id: true, number: true, item: { select: { name: true } } } },
  department: { select: { name: true } },
  createdBy: { select: { name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  lines: {
    orderBy: { lineNumber: "asc" },
    include: {
      item: { include: { material: true } },
      supplier: { select: { id: true, code: true, name: true } },
      orderLines,
    },
  },
} satisfies Prisma.PurchaseRequestInclude;

/** 製造指示の不足から作った購買依頼 */
export const listRequestsOf = (productionOrderId: string) =>
  db.purchaseRequest.findMany({ where: { productionOrderId }, include: listInclude, orderBy: { number: "asc" } });

export type PurchaseRequestRow = Prisma.PurchaseRequestGetPayload<{ include: typeof listInclude }>;
export type PurchaseRequestDetail = Prisma.PurchaseRequestGetPayload<{ include: typeof purchaseRequestInclude }>;

/** 取り消していない発注の明細。なければ、まだ発注していない */
export const activeOrderLine = <Line extends { purchaseOrder: { status: PurchaseOrderStatus } }>(line: {
  orderLines: Line[];
}) => line.orderLines.find((row) => row.purchaseOrder.status !== "CANCELLED");

export function requestProgress(row: {
  status: PurchaseRequestStatus;
  lines: { orderLines: { purchaseOrder: { status: PurchaseOrderStatus } }[] }[];
}): PurchaseRequestProgress {
  if (row.status !== "APPROVED") return row.status;
  const ordered = row.lines.filter(activeOrderLine).length;
  return ordered === 0 ? "WAITING" : ordered < row.lines.length ? "PARTIAL" : "ORDERED";
}

function whereOf(params: PurchaseRequestListParams): Prisma.PurchaseRequestWhereInput {
  const { q, status, source, department, from, to } = params;
  return {
    ...(q && {
      OR: [
        { number: { contains: q.normalize("NFKC"), mode: "insensitive" } },
        { purpose: { contains: q, mode: "insensitive" } },
        { lines: { some: { name: { contains: q, mode: "insensitive" } } } },
        { createdBy: { name: { contains: q, mode: "insensitive" } } },
      ],
    }),
    ...(status === "WAITING"
      ? { status: "APPROVED", lines: { some: NOT_ORDERED } }
      : status === "ORDERED"
        ? { status: "APPROVED", lines: { none: NOT_ORDERED } }
        : status !== "ALL" && { status }),
    ...(source !== "ALL" && { source }),
    ...(department !== "ALL" && { departmentId: department }),
    requestDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: PurchaseRequestListParams): Prisma.PurchaseRequestOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listPurchaseRequests(params: PurchaseRequestListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.purchaseRequest.count({ where }),
    db.purchaseRequest.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

/** 出力は明細ごとの行にする */
export async function listPurchaseRequestLinesForExport(params: PurchaseRequestListParams) {
  const rows = await db.purchaseRequest.findMany({
    where: whereOf(params),
    include: purchaseRequestInclude,
    orderBy: orderOf(params),
  });
  return rows.flatMap((request) => request.lines.map((line) => ({ request, line })));
}

export type PurchaseRequestLineRow = Awaited<ReturnType<typeof listPurchaseRequestLinesForExport>>[number];

export async function getPurchaseRequest(id: string) {
  return db.purchaseRequest.findUnique({ where: { id }, include: purchaseRequestInclude });
}

const waitingInclude = {
  item: { select: { id: true, code: true, leadTimeDays: true } },
  supplier: { select: { id: true, code: true, name: true, isActive: true } },
  purchaseRequest: {
    select: {
      id: true,
      number: true,
      purpose: true,
      department: { select: { name: true } },
      createdBy: { select: { name: true } },
    },
  },
} satisfies Prisma.PurchaseRequestLineInclude;

export type WaitingLine = Prisma.PurchaseRequestLineGetPayload<{ include: typeof waitingInclude }>;

/** 承認されて、発注を待っている明細 */
export async function listWaitingLines(params: WaitingLineListParams): Promise<WaitingLine[]> {
  const { q, supplier, dueFrom, dueTo, sort, dir } = params;
  return db.purchaseRequestLine.findMany({
    where: {
      ...NOT_ORDERED,
      purchaseRequest: { status: "APPROVED" },
      ...(q && {
        OR: [
          { purchaseRequest: { number: { contains: q.normalize("NFKC"), mode: "insensitive" } } },
          { purchaseRequest: { purpose: { contains: q, mode: "insensitive" } } },
          { name: { contains: q, mode: "insensitive" } },
          { item: { code: { contains: q.normalize("NFKC"), mode: "insensitive" } } },
        ],
      }),
      ...(supplier !== "ALL" && { supplierId: supplier }),
      desiredDate: dateRange(dueFrom, dueTo),
    },
    include: waitingInclude,
    orderBy: [
      sort === "desiredDate" ? { desiredDate: dir } : { purchaseRequest: { number: dir } },
      { purchaseRequest: { number: "asc" } },
      { lineNumber: "asc" },
    ],
  });
}

export const countWaitingLines = () =>
  db.purchaseRequestLine.count({ where: { ...NOT_ORDERED, purchaseRequest: { status: "APPROVED" } } });
