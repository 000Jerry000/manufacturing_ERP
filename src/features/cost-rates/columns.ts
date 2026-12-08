import type { RateHistoryRow } from "@/features/cost-rates/queries";
import {
  LABOR_METHOD_LABELS,
  OVERHEAD_METHOD_LABELS,
  OVERHEAD_RATE_UNITS,
  RATE_KIND_LABELS,
  effectiveFromLabel,
} from "@/features/cost-rates/schema";
import type { LaborRateMethod, OverheadMethod } from "@/generated/prisma/enums";
import type { Column } from "@/lib/audit";
import { formatDecimal } from "@/lib/format";

type Policy = {
  effectiveFrom: Date;
  laborMethod: LaborRateMethod;
  overtimePremium: { toString(): string };
  overheadMethod: OverheadMethod;
  overheadRate: { toString(): string };
  notes: string;
};

export const overheadRateText = (policy: Pick<Policy, "overheadMethod" | "overheadRate">) =>
  policy.overheadMethod === "PROCESS_HOUR"
    ? ""
    : `${formatDecimal(policy.overheadRate)}${OVERHEAD_RATE_UNITS[policy.overheadMethod]}`;

export const POLICY_COLUMNS: readonly Column<Policy>[] = [
  ["適用開始日", (row) => effectiveFromLabel(row.effectiveFrom)],
  ["労務費の計算方法", (row) => LABOR_METHOD_LABELS[row.laborMethod]],
  ["時間外の割増率", (row) => `${row.overtimePremium.toString()}%`],
  ["製造間接費の配賦方法", (row) => OVERHEAD_METHOD_LABELS[row.overheadMethod]],
  ["配賦の単価・率", overheadRateText],
  ["備考", (row) => row.notes],
];

export const rateStateLabel = (row: { isCurrent: boolean; isFuture: boolean }) =>
  row.isCurrent ? "適用中" : row.isFuture ? "適用前" : "過去";

export const RATE_HISTORY_COLUMNS: readonly Column<RateHistoryRow>[] = [
  ["種類", (row) => RATE_KIND_LABELS[row.kind]],
  ["コード", (row) => row.code],
  ["名称", (row) => row.name],
  ["適用開始日", (row) => effectiveFromLabel(row.effectiveFrom)],
  ["労務費の単価(円/時)", (row) => row.laborRate.toString(), "number"],
  ["経費の単価(円/時)", (row) => row.overheadRate?.toString() ?? "", "number"],
  ["状態", rateStateLabel],
  ["備考", (row) => row.notes],
  ["登録した人", (row) => row.createdBy?.name ?? ""],
];
