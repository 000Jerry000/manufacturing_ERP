import { type OrderSummaryRow, type WorkTimeRow, internalCostOf } from "@/features/order-summary/queries";
import { hoursOf } from "@/features/work-logs/summary";
import type { Column } from "@/lib/audit";
import { percentOf } from "@/lib/money";

/** 画面の表と、CSV・Excel・PDF の出力で、同じ列を使う */

type Labels = { code: string; name: string };

export const PRODUCT_LABELS: Labels = { code: "製品コード", name: "製品名" };
export const EMPLOYEE_LABELS: Labels = { code: "社員番号", name: "担当者" };

export const workTimeColumns = ({ code, name }: Labels, showCost: boolean): readonly Column<WorkTimeRow>[] => [
  [code, (row) => row.code],
  [name, (row) => row.name],
  ["指示書(件)", (row) => String(row.orders), "number"],
  ["段取り(時間)", (row) => hoursOf(row.setup), "number"],
  ["加工(時間)", (row) => hoursOf(row.run), "number"],
  ["検査(時間)", (row) => hoursOf(row.inspection), "number"],
  ["手直し(時間)", (row) => hoursOf(row.rework), "number"],
  ["合計(時間)", (row) => hoursOf(row.total), "number"],
  ...(showCost
    ? ([["労務費(円)", (row) => row.labor.toDecimalPlaces(0).toString(), "yen"]] as Column<WorkTimeRow>[])
    : []),
];

export const ORDER_SUMMARY_COLUMNS: readonly Column<OrderSummaryRow>[] = [
  ["受注番号", (row) => row.number],
  ["得意先", (row) => row.customer.name],
  ["件名", (row) => row.subject],
  ["受注金額(税抜)", (row) => row.amount.toString(), "yen"],
  ["社内工数(時間)", (row) => hoursOf(row.minutes), "number"],
  ["材料費", (row) => row.material.toString(), "yen"],
  ["社内加工費", (row) => internalCostOf(row).toString(), "yen"],
  ["外注費", (row) => row.outsourcing.toString(), "yen"],
  ["原価の合計", (row) => row.total.toString(), "yen"],
  ["利益", (row) => row.profit?.toString() ?? "", "yen"],
  ["利益率(%)", (row) => (row.profit && percentOf(row.profit, row.amount)?.toFixed(1)) ?? "", "number"],
  ["製造", (row) => (row.isFinished ? "完了" : "製造中")],
];
