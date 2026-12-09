import "server-only";
import { RATE_KIND_LABELS, type RateHistoryParams } from "@/features/cost-rates/schema";
import { hourlyOverheadOf } from "@/features/cost-rates/rates";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, fromIsoDate, toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { db } from "@/server/db";

/** 画面では、呼び出し側で costs.view を確認してから使うこと */

type Tx = Prisma.TransactionClient;

const latestOn = (isoDate: string) =>
  ({ where: { effectiveFrom: { lte: fromIsoDate(isoDate) } }, orderBy: { effectiveFrom: "desc" }, take: 1 }) as const;

/** その日に適用している原価計算の基準 */
export async function getCostPolicyOn(tx: Tx, isoDate: string) {
  const [policy] = await tx.costPolicy.findMany(latestOn(isoDate));
  if (!policy) throw new Error(`原価計算の基準がありません: ${isoDate}`);
  return policy;
}

/** その日に適用している工程の時間単価(労務費と、配賦方法に応じた製造間接費) */
export async function getStandardRates(tx: Tx, isoDate: string, processIds: string[]) {
  const policy = await getCostPolicyOn(tx, isoDate);
  const processes = await tx.process.findMany({
    where: { id: { in: processIds } },
    select: { id: true, rates: latestOn(isoDate) },
  });
  const rates = new Map(
    processes.map(({ id, rates: [row] }) => {
      const laborRate = toDecimal(row?.laborRate ?? 0);
      return [id, { laborRate, overheadRate: hourlyOverheadOf(policy, { laborRate, overheadRate: row?.overheadRate ?? 0 }) }];
    }),
  );
  return { policy, rates };
}

/** 今日の単価。画面で、製品の加工費を示すために使う */
export async function getCurrentRates(processIds: string[]) {
  return (await getStandardRates(db, businessToday(), processIds)).rates;
}

/** 作業日に適用する時間単価。社員ごとの単価を使う基準でも、登録のない社員には工程の単価を使う */
export async function getWorkRates(tx: Tx, isoDate: string, target: { processId: string; employeeId: string }) {
  const policy = await getCostPolicyOn(tx, isoDate);
  const { where, orderBy } = latestOn(isoDate);
  const process = await tx.processRate.findFirst({ where: { processId: target.processId, ...where }, orderBy });
  const employee =
    policy.laborMethod === "EMPLOYEE"
      ? await tx.employeeRate.findFirst({ where: { employeeId: target.employeeId, ...where }, orderBy })
      : null;
  const laborRate = toDecimal(employee?.hourlyRate ?? process?.laborRate ?? 0);
  return {
    laborRate: laborRate.toString(),
    overheadRate: hourlyOverheadOf(policy, { laborRate, overheadRate: process?.overheadRate ?? 0 }).toString(),
    overtimePremium: policy.overtimePremium.toString(),
  };
}

// ---- 画面 --------------------------------------------------

const createdBy = { select: { name: true } } as const;

export async function listCostPolicies(today = businessToday()) {
  const rows = await db.costPolicy.findMany({ include: { createdBy }, orderBy: { effectiveFrom: "desc" } });
  const current = rows.find((row) => toIsoDate(row.effectiveFrom) <= today)!;
  return { current, rows: rows.map((row) => ({ ...row, ...stateOf(row, current, today) })) };
}

const stateOf = (row: { id: string; effectiveFrom: Date }, current: { id: string } | undefined, today: string) => ({
  isCurrent: row.id === current?.id,
  isFuture: toIsoDate(row.effectiveFrom) > today,
});

/** 現在の単価と、これから適用する単価 */
const splitRates = <Row extends { id: string; effectiveFrom: Date }>(rates: Row[], today: string) => ({
  current: rates.find((row) => toIsoDate(row.effectiveFrom) <= today) ?? null,
  next: rates.findLast((row) => toIsoDate(row.effectiveFrom) > today) ?? null,
  revisions: rates.length,
});

const allRates = { orderBy: { effectiveFrom: "desc" } } as const;

export async function listProcessRates(today = businessToday()) {
  const rows = await db.process.findMany({
    where: { isOutsourced: false, isActive: true },
    include: { rates: allRates },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
  return rows.map(({ rates, ...row }) => ({ ...row, ...splitRates(rates, today) }));
}

/** 作業実績を登録したことがあるか、単価を登録した在籍中の社員 */
export async function listEmployeeRates(today = businessToday()) {
  const rows = await db.employee.findMany({
    where: {
      OR: [{ retirementDate: null }, { retirementDate: { gte: fromIsoDate(today) } }],
      AND: { OR: [{ rates: { some: {} } }, { workLogs: { some: {} } }, { assignedOperations: { some: {} } }] },
    },
    include: { department: { select: { name: true } }, rates: allRates },
    orderBy: { code: "asc" },
  });
  return rows.map(({ rates, ...row }) => ({ ...row, ...splitRates(rates, today) }));
}

/** 工程と社員の単価の履歴。件数が限られるため、まとめて読み込んでから並べ替える */
async function loadRateHistory({ q, kind, sort, dir }: RateHistoryParams) {
  const query = q.normalize("NFKC").toLowerCase();
  const matches = (row: { code: string; name: string }) =>
    !query || row.code.toLowerCase().includes(query) || row.name.normalize("NFKC").toLowerCase().includes(query);
  const today = businessToday();
  const [processes, employees] = await Promise.all([
    kind === "EMPLOYEE" ? [] : db.process.findMany({ include: { rates: { ...allRates, include: { createdBy } } } }),
    kind === "PROCESS"
      ? []
      : db.employee.findMany({ where: { rates: { some: {} } }, include: { rates: { ...allRates, include: { createdBy } } } }),
  ]);
  const rows = [
    ...processes.filter((row) => !row.isOutsourced && matches(row)).flatMap(({ rates, code, name }) =>
      rates.map((rate) => ({
        ...rate,
        kind: "PROCESS" as keyof typeof RATE_KIND_LABELS,
        code,
        name,
        laborRate: rate.laborRate,
        overheadRate: rate.overheadRate as Prisma.Decimal | null,
        ...stateOf(rate, splitRates(rates, today).current ?? undefined, today),
      })),
    ),
    ...employees.filter(matches).flatMap(({ rates, code, name }) =>
      rates.map((rate) => ({
        ...rate,
        kind: "EMPLOYEE" as keyof typeof RATE_KIND_LABELS,
        code,
        name,
        laborRate: rate.hourlyRate,
        overheadRate: null,
        ...stateOf(rate, splitRates(rates, today).current ?? undefined, today),
      })),
    ),
  ];
  const direction = dir === "asc" ? 1 : -1;
  const byCode = (a: { code: string }, b: { code: string }) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  return rows.toSorted((a, b) =>
    sort === "code"
      ? direction * byCode(a, b) || b.effectiveFrom.getTime() - a.effectiveFrom.getTime()
      : direction * (a.effectiveFrom.getTime() - b.effectiveFrom.getTime()) || byCode(a, b),
  );
}

export type RateHistoryRow = Awaited<ReturnType<typeof loadRateHistory>>[number];

export async function listRateHistory(params: RateHistoryParams) {
  const rows = await loadRateHistory(params);
  return { total: rows.length, rows: rows.slice((params.page - 1) * params.size, params.page * params.size) };
}

export const listRateHistoryForExport = loadRateHistory;
