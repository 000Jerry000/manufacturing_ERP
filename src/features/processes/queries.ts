import "server-only";
import type { ProcessListParams } from "@/features/processes/schema";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import { pageOf } from "@/server/list-query";

/** 呼び出し側で processes.view を確認してから使うこと。時間単価は canViewProcessRate で出し分ける */

export const processInclude = () =>
  ({
    supplier: { select: { id: true, code: true, name: true } },
    /** 今日、適用している時間単価 */
    rates: { where: { effectiveFrom: { lte: fromIsoDate(businessToday()) } }, orderBy: { effectiveFrom: "desc" }, take: 1 },
  }) satisfies Prisma.ProcessInclude;

export type ProcessRow = Prisma.ProcessGetPayload<{ include: ReturnType<typeof processInclude> }>;

const whereOf = ({ q, status }: ProcessListParams): Prisma.ProcessWhereInput => ({
  ...(q && {
    OR: [{ code: { contains: q.normalize("NFKC"), mode: "insensitive" } }, { name: { contains: q } }],
  }),
  ...(status !== "all" && { isActive: status === "active" }),
});

const orderOf = ({ sort, dir }: ProcessListParams): Prisma.ProcessOrderByWithRelationInput[] => [
  { [sort]: dir },
  { code: "asc" },
];

export async function listProcesses(params: ProcessListParams) {
  const where = whereOf(params);
  const [total, rows] = await Promise.all([
    db.process.count({ where }),
    db.process.findMany({ where, include: processInclude(), orderBy: orderOf(params), ...pageOf(params) }),
  ]);
  return { total, rows };
}

export async function listProcessesForExport(params: ProcessListParams) {
  return db.process.findMany({ where: whereOf(params), include: processInclude(), orderBy: orderOf(params) });
}

export async function listActiveProcesses() {
  return db.process.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });
}

export async function getProcess(id: string) {
  return db.process.findUnique({ where: { id }, include: processInclude() });
}
