import "server-only";
import type { StandardListParams } from "@/features/inspection-standards/schema";
import type { Prisma } from "@/generated/prisma/client";
import type { InspectionType } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { pageOf } from "@/server/list-query";

/** 呼び出し側で inspections.view を確認してから使うこと */

export const standardInclude = {
  item: { select: { id: true, code: true, name: true, unit: true, type: true } },
  process: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
  items: { orderBy: { lineNumber: "asc" } },
} satisfies Prisma.InspectionStandardInclude;

export type StandardDetail = Prisma.InspectionStandardGetPayload<{ include: typeof standardInclude }>;

const listInclude = { ...standardInclude, _count: { select: { inspections: true } } } as const;

/** 検査基準を決める単位。品目、検査の種類、工程の組み合わせごとに、使用中の版は 1 つだけ */
export type StandardTarget = { itemId: string; type: InspectionType; processId: string | null };

const targetOf = ({ itemId, type, processId }: StandardTarget) => ({ itemId, type, processId });

const whereOf = ({ q, type, state }: StandardListParams): Prisma.InspectionStandardWhereInput => ({
  ...(q && {
    OR: [
      { item: { code: { contains: q.normalize("NFKC"), mode: "insensitive" } } },
      { item: { name: { contains: q, mode: "insensitive" } } },
      { items: { some: { name: { contains: q, mode: "insensitive" } } } },
    ],
  }),
  ...(type !== "ALL" && { type }),
  ...(state !== "ALL" && { retiredAt: state === "CURRENT" ? null : { not: null } }),
});

const orderOf = ({ sort, dir }: StandardListParams): Prisma.InspectionStandardOrderByWithRelationInput[] => [
  sort === "code" ? { item: { code: dir } } : { createdAt: dir },
  { type: "asc" },
  { process: { sortOrder: "asc" } },
  { revision: "desc" },
];

export async function listStandards(params: StandardListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.inspectionStandard.count({ where }),
    db.inspectionStandard.findMany({ where, include: listInclude, orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

/** 検査項目ごとに 1 行にする */
export async function listStandardItemsForExport(params: StandardListParams) {
  const rows = await db.inspectionStandard.findMany({
    where: whereOf(params),
    include: standardInclude,
    orderBy: orderOf(params),
  });
  return rows.flatMap(({ items, ...standard }) => items.map((item) => ({ standard, item })));
}

export type StandardItemRow = Awaited<ReturnType<typeof listStandardItemsForExport>>[number];

export const findCurrentStandard = (tx: Prisma.TransactionClient, target: StandardTarget) =>
  tx.inspectionStandard.findFirst({ where: { ...targetOf(target), retiredAt: null }, include: standardInclude });

/** 詳細画面では、同じ対象のほかの版も示す */
export async function getStandard(id: string) {
  const standard = await db.inspectionStandard.findUnique({ where: { id }, include: standardInclude });
  if (!standard) return null;
  const revisions = await db.inspectionStandard.findMany({
    where: targetOf(standard),
    include: listInclude,
    orderBy: { revision: "desc" },
  });
  return { ...standard, revisions };
}

/** 測定値の推移に使う検査の件数 */
const TREND_INSPECTIONS = 20;

/**
 * 同じ対象の検査での、項目ごとの測定値。古い順に返す。
 * 版が替わっても比べられるよう、項目の ID ではなく名前でまとめる。
 */
export async function listMeasurementTrends({ items, ...target }: StandardDetail) {
  const inspections = await db.inspection.findMany({
    where: {
      itemId: target.itemId,
      type: target.type,
      status: { not: "CANCELLED" },
      ...(target.processId && { operation: { processId: target.processId } }),
    },
    select: {
      id: true,
      number: true,
      inspectionDate: true,
      measurements: { where: { name: { in: items.map((item) => item.name) } } },
    },
    orderBy: [{ inspectionDate: "desc" }, { number: "desc" }],
    take: TREND_INSPECTIONS,
  });
  return items.map((item) => ({
    item,
    results: inspections
      .toReversed()
      .flatMap(({ measurements, ...inspection }) =>
        measurements.filter((line) => line.name === item.name).map((line) => ({ ...line, inspection })),
      ),
  }));
}

/** 工程内検査の基準で選べる工程 */
export const listStandardProcesses = (currentId?: string | null) =>
  db.process.findMany({
    where: { OR: [{ isActive: true }, ...(currentId ? [{ id: currentId }] : [])] },
    select: { id: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });

/** 登録画面を、品目を選んだ状態で開くとき */
export const findStandardItem = (id: string) =>
  db.item.findFirst({ where: { id, isActive: true }, select: { id: true, code: true, name: true, unit: true, type: true } });
