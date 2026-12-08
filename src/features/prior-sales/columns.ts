import type { PriorSaleRow } from "@/features/prior-sales/queries";
import { percentOf } from "@/features/reports/queries";
import type { Column } from "@/lib/audit";
import { toIsoDate } from "@/lib/format";
import { monthLabel } from "@/lib/work-calendar";

type PriorSale = Pick<PriorSaleRow, "month" | "amount" | "cost" | "notes">;

export const monthOfSale = (row: { month: Date }) => monthLabel(toIsoDate(row.month).slice(0, 7));

const MONTH: Column<PriorSale> = ["月", monthOfSale];
const AMOUNT: Column<PriorSale> = ["売上高(円)", (row) => row.amount.toString(), "yen"];
const COST: Column<PriorSale> = ["売上原価(円)", (row) => row.cost.toString(), "yen"];
const NOTES: Column<PriorSale> = ["備考", (row) => row.notes];

export const PRIOR_SALE_AUDIT_COLUMNS = [MONTH, AMOUNT, COST, NOTES];

/** 原価と粗利は、原価を見られる人だけに出力する */
export const priorSaleColumns = (showCost: boolean): readonly Column<PriorSale>[] => [
  MONTH,
  AMOUNT,
  ...(showCost
    ? ([
        COST,
        ["粗利(円)", (row) => row.amount.sub(row.cost).toString(), "yen"],
        ["粗利率(%)", (row) => percentOf(row.amount.sub(row.cost), row.amount), "number"],
      ] as const satisfies readonly Column<PriorSale>[])
    : []),
  NOTES,
];
