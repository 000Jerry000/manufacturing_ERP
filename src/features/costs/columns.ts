import {
  type CostHistoryRow,
  type CostListRow,
  type ProductCostRow,
  confirmedUnitCost,
  varianceRate,
} from "@/features/costs/queries";
import { COST_HISTORY_STATES } from "@/features/costs/schema";
import { PRODUCTION_STATUS } from "@/features/production/schema";
import type { Column } from "@/lib/audit";
import { businessToday, formatDateTime } from "@/lib/format";
import { percentOf } from "@/lib/money";

/** 表計算ソフトで扱えるよう、割合は「%」を付けない数値にする */
const rateText = (...args: Parameters<typeof percentOf>) => percentOf(...args)?.toDecimalPlaces(1).toString() ?? "";

export const COST_COLUMNS: readonly Column<CostListRow>[] = [
  ["製造番号", (row) => row.number],
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["受注番号", (row) => row.salesOrderLine?.salesOrder.number ?? ""],
  ["得意先名", (row) => row.salesOrderLine?.salesOrder.customer.name ?? ""],
  ["状態", (row) => PRODUCTION_STATUS[row.status].label],
  ["完成日", (row) => (row.completedAt ? businessToday(row.completedAt).replaceAll("-", "/") : "")],
  ["製造数", (row) => row.quantity.toString(), "number"],
  ["完成数", (row) => row.completedQuantity.toString(), "number"],
  ["見込み材料費", (row) => row.planned.material.toString(), "number"],
  ["見込み労務費", (row) => row.planned.labor.toString(), "number"],
  ["見込み経費", (row) => row.planned.overhead.toString(), "number"],
  ["見込み外注費", (row) => row.planned.outsourcing.toString(), "number"],
  ["見込み原価", (row) => row.plannedTotal.toString(), "number"],
  ["実際材料費", (row) => row.actual.material.toString(), "number"],
  ["実際労務費", (row) => row.actual.labor.toString(), "number"],
  ["実際経費", (row) => row.actual.overhead.toString(), "number"],
  ["実際外注費", (row) => row.actual.outsourcing.toString(), "number"],
  ["実際原価", (row) => row.actualTotal.toString(), "number"],
  ["差異", (row) => row.variance.toString(), "number"],
  ["差異率(%)", (row) => rateText(row.variance, row.plannedTotal), "number"],
  ["単位あたり実際原価", (row) => row.unitCost?.toString() ?? "", "number"],
  ["標準原価", (row) => row.standardCost.toString(), "number"],
  ["完成数の販売金額", (row) => row.sales?.amount.toString() ?? "", "number"],
  ["販売金額の根拠", (row) => (row.sales ? (row.sales.isEstimate ? "標準販売単価" : "受注") : "")],
  ["粗利", (row) => row.profit?.toString() ?? "", "number"],
  ["粗利率(%)", (row) => (row.profit ? rateText(row.profit, row.sales!.amount) : ""), "number"],
];

export const PRODUCT_COST_COLUMNS: readonly Column<ProductCostRow>[] = [
  ["製品コード", (row) => row.item.code],
  ["製品名", (row) => row.item.name],
  ["単位", (row) => row.item.unit],
  ["製造の件数", (row) => String(row.orders), "number"],
  ["完成数", (row) => row.quantity.toString(), "number"],
  ["標準原価", (row) => row.item.standardCost.toString(), "number"],
  ["単位あたり見込み原価", (row) => row.plannedUnitCost?.toString() ?? "", "number"],
  ["単位あたり実際原価", (row) => row.unitCost?.toString() ?? "", "number"],
  ["最も低い製造", (row) => row.minUnitCost?.toString() ?? "", "number"],
  ["最も高い製造", (row) => row.maxUnitCost?.toString() ?? "", "number"],
  ["直近の製造", (row) => row.latestUnitCost?.toString() ?? "", "number"],
  ["実際材料費", (row) => row.actual.material.toString(), "number"],
  ["実際労務費", (row) => row.actual.labor.toString(), "number"],
  ["実際経費", (row) => row.actual.overhead.toString(), "number"],
  ["実際外注費", (row) => row.actual.outsourcing.toString(), "number"],
  ["実際原価", (row) => row.actualTotal.toString(), "number"],
  ["見込み原価", (row) => row.plannedTotal.toString(), "number"],
  ["差異", (row) => row.variance.toString(), "number"],
  ["差異率", (row) => varianceRate(row.plannedTotal, row.actualTotal)],
  ["完成数の販売金額", (row) => row.sales.toString(), "number"],
  ["粗利", (row) => (row.sales.isZero() ? "" : row.profit.toString()), "number"],
  ["粗利率(%)", (row) => rateText(row.profit, row.sales), "number"],
];

export const costStateOf = (row: { cancelledAt: Date | null }) => (row.cancelledAt ? "CANCELLED" : "VALID");

export const COST_HISTORY_COLUMNS: readonly Column<CostHistoryRow>[] = [
  ["確定日時", (row) => formatDateTime(row.confirmedAt)],
  ["製造番号", (row) => row.productionOrder.number],
  ["製品コード", (row) => row.productionOrder.item.code],
  ["製品名", (row) => row.productionOrder.item.name],
  ["完成数", (row) => row.completedQuantity.toString(), "number"],
  ["材料費", (row) => row.materialCost.toString(), "number"],
  ["労務費", (row) => row.laborCost.toString(), "number"],
  ["経費", (row) => row.overheadCost.toString(), "number"],
  ["外注費", (row) => row.outsourcingCost.toString(), "number"],
  ["実際原価", (row) => row.totalCost.toString(), "number"],
  ["単位あたり実際原価", (row) => confirmedUnitCost(row)?.toString() ?? "", "number"],
  ["確定時の標準原価", (row) => row.standardCost.toString(), "number"],
  ["状態", (row) => COST_HISTORY_STATES[costStateOf(row)]],
  ["取消日時", (row) => (row.cancelledAt ? formatDateTime(row.cancelledAt) : "")],
  ["確定した人", (row) => row.confirmedBy?.name ?? ""],
];
