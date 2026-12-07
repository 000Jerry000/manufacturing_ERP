import "server-only";
import type { InspectionListParams } from "@/features/inspections/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { InspectionType } from "@/generated/prisma/enums";
import { businessToday, fromIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { dateRange, pageOf } from "@/server/list-query";

/** 呼び出し側で inspections.view を確認してから使うこと */

export const inspectionInclude = {
  item: { include: { product: true, material: true } },
  inspector: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  operation: { include: { process: { select: { name: true } } } },
  productionOrder: {
    select: {
      id: true,
      number: true,
      quantity: true,
      salesOrderLine: {
        select: { salesOrder: { select: { id: true, number: true, customer: { select: { name: true } } } } },
      },
    },
  },
  goodsReceiptLine: {
    include: { goodsReceipt: { select: { id: true, number: true, supplier: { select: { name: true } } } } },
  },
  measurements: { orderBy: { lineNumber: "asc" } },
  defects: { orderBy: { lineNumber: "asc" } },
} satisfies Prisma.InspectionInclude;

export type InspectionDetail = Prisma.InspectionGetPayload<{ include: typeof inspectionInclude }>;

function whereOf({ q, type, status, result, from, to }: InspectionListParams): Prisma.InspectionWhereInput {
  const halfWidth = q.normalize("NFKC");
  return {
    ...(q && {
      OR: [
        { number: { contains: halfWidth, mode: "insensitive" } },
        { item: { code: { contains: halfWidth, mode: "insensitive" } } },
        { item: { name: { contains: q, mode: "insensitive" } } },
        { productionOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
        { goodsReceiptLine: { goodsReceipt: { number: { contains: halfWidth, mode: "insensitive" } } } },
      ],
    }),
    ...(type !== "ALL" && { type }),
    ...(status !== "ALL" && { status }),
    ...(result !== "ALL" && { defectQuantity: result === "DEFECT" ? { gt: 0 } : 0 }),
    inspectionDate: dateRange(from, to),
  };
}

const orderOf = ({ sort, dir }: InspectionListParams): Prisma.InspectionOrderByWithRelationInput[] => [
  { [sort]: dir },
  { number: "desc" },
];

export async function listInspections(params: InspectionListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.inspection.count({ where }),
    db.inspection.findMany({ where, include: inspectionInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export async function listInspectionsForExport(params: InspectionListParams) {
  return db.inspection.findMany({ where: whereOf(params), include: inspectionInclude, orderBy: orderOf(params) });
}

export async function getInspection(id: string) {
  return db.inspection.findUnique({ where: { id }, include: inspectionInclude });
}

export async function listInspectionsOf(where: { productionOrderId: string } | { goodsReceiptId: string }) {
  return db.inspection.findMany({
    where:
      "goodsReceiptId" in where
        ? { goodsReceiptLine: { goodsReceiptId: where.goodsReceiptId } }
        : { productionOrderId: where.productionOrderId },
    include: inspectionInclude,
    orderBy: { number: "desc" },
  });
}

/** 同じ品目・同じ種類の前回の検査から、検査項目と規格を引き継ぐ */
export async function previousMeasurements(itemId: string, type: InspectionType, operationId?: string) {
  const operation = operationId
    ? await db.productionOrderOperation.findUnique({ where: { id: operationId }, select: { processId: true } })
    : null;
  const previous = await db.inspection.findFirst({
    where: {
      itemId,
      type,
      status: { not: "CANCELLED" },
      ...(operation && { operation: { processId: operation.processId } }),
    },
    orderBy: { number: "desc" },
    include: { measurements: { orderBy: { lineNumber: "asc" } } },
  });
  return previous?.measurements ?? [];
}

/** すべての工程が終わり、最終検査をまだ登録していない製造指示 */
export async function listOrdersToInspect() {
  return db.productionOrder.findMany({
    where: { status: "INSPECTION", inspections: { none: { type: "FINAL", status: { not: "CANCELLED" } } } },
    include: {
      item: true,
      operations: { orderBy: { sequence: "desc" }, take: 1 },
      salesOrderLine: { select: { salesOrder: { select: { customer: { select: { name: true } } } } } },
    },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
  });
}

/** 受入検査を促す期間(日) */
const RECEIVING_DAYS = 30;

/** 最近入荷した材料のうち、受入検査をまだ登録していないもの */
export async function listReceiptsToInspect() {
  return db.goodsReceiptLine.findMany({
    where: {
      acceptedQuantity: { gt: 0 },
      purchaseOrderLine: { itemId: { not: null } },
      goodsReceipt: {
        cancelledAt: null,
        receiptDate: { gte: fromIsoDate(addCalendarDays(businessToday(), -RECEIVING_DAYS)) },
      },
      inspections: { none: { status: { not: "CANCELLED" } } },
    },
    include: {
      goodsReceipt: { select: { id: true, number: true, receiptDate: true, supplier: { select: { name: true } } } },
      purchaseOrderLine: { include: { item: { select: { code: true, name: true } } } },
    },
    orderBy: [{ goodsReceipt: { receiptDate: "asc" } }, { id: "asc" }],
  });
}
