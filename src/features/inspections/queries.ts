import "server-only";
import { findCurrentStandard } from "@/features/inspection-standards/queries";
import { STOCKED_PURCHASE } from "@/features/inventory/positions";
import type { InspectionListParams, MeasurementListParams } from "@/features/inspections/schema";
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
  defects: { orderBy: { lineNumber: "asc" }, include: { defectCategory: { select: { name: true } } } },
  standard: { include: { items: { orderBy: { lineNumber: "asc" } } } },
  purchaseReturn: { select: { id: true, number: true, cancelledAt: true } },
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
    ...(result !== "ALL" && { result }),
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

type MeasurementTarget = { itemId: string; type: InspectionType; processId: string | null };

/** 検査を登録するときの検査基準 */
export const getStandardFor = (target: MeasurementTarget) => findCurrentStandard(db, target);

/** 検査基準を決めていない品目では、同じ品目・同じ種類の前回の検査から、検査項目と規格を引き継ぐ */
export async function previousMeasurements({ itemId, type, processId }: MeasurementTarget) {
  const previous = await db.inspection.findFirst({
    where: {
      itemId,
      type,
      status: { not: "CANCELLED" },
      ...(processId && { operation: { processId } }),
    },
    orderBy: { number: "desc" },
    include: { measurements: { orderBy: { lineNumber: "asc" } } },
  });
  return previous?.measurements ?? [];
}

/** すべての工程が終わり、最終検査をまだ登録していない指示書 */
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

/** 最近入荷した材料のうち、受入検査をまだ登録していないもの。検査基準のある材料を先に並べる */
export async function listReceiptsToInspect() {
  const rows = await db.goodsReceiptLine.findMany({
    where: {
      acceptedQuantity: { gt: 0 },
      purchaseOrderLine: { itemId: { not: null } },
      goodsReceipt: {
        cancelledAt: null,
        receiptDate: { gte: fromIsoDate(addCalendarDays(businessToday(), -RECEIVING_DAYS)) },
        // 在庫と連動しない指示書のための材料は、届いたらそのまま使うため、検査の対象にしない
        purchaseOrder: STOCKED_PURCHASE,
      },
      inspections: { none: { status: { not: "CANCELLED" } } },
    },
    include: {
      goodsReceipt: { select: { id: true, number: true, receiptDate: true, supplier: { select: { name: true } } } },
      purchaseOrderLine: {
        include: {
          item: {
            select: {
              code: true,
              name: true,
              inspectionStandards: { where: { type: "RECEIVING", retiredAt: null }, select: { id: true, revision: true } },
            },
          },
        },
      },
    },
    orderBy: [{ goodsReceipt: { receiptDate: "asc" } }, { id: "asc" }],
  });
  return rows
    .map((row) => ({ ...row, standard: row.purchaseOrderLine.item!.inspectionStandards[0] ?? null }))
    .toSorted((a, b) => Number(b.standard !== null) - Number(a.standard !== null));
}

// ---- 測定の記録 --------------------------------------------

const measurementInclude = {
  inspection: {
    include: {
      item: { select: { id: true, code: true, name: true } },
      inspector: { select: { name: true } },
      operation: { select: { process: { select: { name: true } } } },
      productionOrder: { select: { number: true } },
      goodsReceiptLine: { select: { goodsReceipt: { select: { number: true } } } },
      standard: { select: { id: true, revision: true } },
    },
  },
} satisfies Prisma.InspectionMeasurementInclude;

export type MeasurementHistoryRow = Prisma.InspectionMeasurementGetPayload<{ include: typeof measurementInclude }>;

/** 取り消した検査の測定は含めない */
function measurementWhere(params: MeasurementListParams): Prisma.InspectionMeasurementWhereInput {
  const { q, name, type, judgement, from, to } = params;
  const halfWidth = q.normalize("NFKC");
  return {
    ...(name && { name: { contains: name, mode: "insensitive" } }),
    ...(judgement !== "ALL" && { isPassed: judgement === "PASS" }),
    inspection: {
      status: { not: "CANCELLED" },
      ...(type !== "ALL" && { type }),
      inspectionDate: dateRange(from, to),
      ...(q && {
        OR: [
          { number: { contains: halfWidth, mode: "insensitive" } },
          { item: { code: { contains: halfWidth, mode: "insensitive" } } },
          { item: { name: { contains: q, mode: "insensitive" } } },
          { productionOrder: { number: { contains: halfWidth, mode: "insensitive" } } },
        ],
      }),
    },
  };
}

function measurementOrder({ sort, dir }: MeasurementListParams): Prisma.InspectionMeasurementOrderByWithRelationInput[] {
  const first = {
    inspectionDate: { inspection: { inspectionDate: dir } },
    number: { inspection: { number: dir } },
    item: { inspection: { item: { code: dir } } },
    name: { name: dir },
  }[sort];
  return [first, { inspection: { number: "desc" } }, { lineNumber: "asc" }];
}

export async function listMeasurements(params: MeasurementListParams) {
  const where = measurementWhere(params);
  const [total, failed, rows] = await Promise.all([
    db.inspectionMeasurement.count({ where }),
    db.inspectionMeasurement.count({ where: { AND: [where, { isPassed: false }] } }),
    db.inspectionMeasurement.findMany({
      where,
      include: measurementInclude,
      orderBy: measurementOrder(params),
      ...pageOf(params),
    }),
  ]);
  return { total, failed, rows };
}

export const listMeasurementsForExport = (params: MeasurementListParams) =>
  db.inspectionMeasurement.findMany({
    where: measurementWhere(params),
    include: measurementInclude,
    orderBy: measurementOrder(params),
  });
