import type { ProcessRow } from "@/features/processes/queries";
import type { Column } from "@/lib/audit";

const RATE_COLUMNS: readonly Column<ProcessRow>[] = [
  ["見積の時間単価(円/時)", (row) => (row.isOutsourced ? "" : row.quoteRate.toString()), "yen"],
  ["労務費の単価(円/時)", (row) => row.rates[0]?.laborRate.toString() ?? "", "yen"],
  ["経費の単価(円/時)", (row) => row.rates[0]?.overheadRate.toString() ?? "", "yen"],
];

export const processColumns = (showRate: boolean): readonly Column<ProcessRow>[] => [
  ["工程コード", (row) => row.code],
  ["工程名", (row) => row.name],
  ["区分", (row) => (row.isOutsourced ? "外注" : "社内")],
  ["標準の外注先", (row) => row.supplier?.name ?? ""],
  ...(showRate ? RATE_COLUMNS : []),
  ["1日の能力(分)", (row) => String(row.dailyCapacityMinutes), "number"],
  ["表示順", (row) => String(row.sortOrder), "number"],
  ["備考", (row) => row.notes],
  ["状態", (row) => (row.isActive ? "使用中" : "使用停止")],
];
