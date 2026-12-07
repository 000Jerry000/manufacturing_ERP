import type { CostListRow } from "@/features/costs/queries";
import { PRODUCTION_STATUS } from "@/features/production/schema";
import type { Column } from "@/lib/audit";
import { businessToday } from "@/lib/format";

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
  ["差異", (row) => row.actualTotal.sub(row.plannedTotal).toString(), "number"],
  ["単位あたり実際原価", (row) => row.unitCost?.toString() ?? "", "number"],
  ["標準原価", (row) => row.item.standardCost.toString(), "number"],
];
