import "server-only";
import type { CostListRow } from "@/features/costs/queries";
import { COST_COLUMNS } from "@/features/costs/columns";
import { DEFECT_REPORT_COLUMNS } from "@/features/defect-reports/columns";
import type { ItemPosition } from "@/features/inventory/positions";
import { canViewMaterialCost } from "@/features/items/access";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { DELAY_COLUMNS } from "@/features/production/columns";
import type { DelayedOrder } from "@/features/production/delay-queries";
import { PURCHASE_ORDER_TYPE_LABELS } from "@/features/purchase-orders/schema";
import { suggestionColumns } from "@/features/replenishment/columns";
import type { Suggestion } from "@/features/replenishment/queries";
import { marginColumns } from "@/features/reports/columns";
import { type Permissions, count, countOf, monthOf, table, totalOf, yen } from "@/features/reports/definition";
import { type MonthRange, asOfDate } from "@/features/reports/period";
import { type SalesShare, percentOf } from "@/features/reports/queries";
import * as queries from "@/features/reports/supply-queries";
import { supplierPerformanceColumns } from "@/features/supplier-performance/columns";
import type { SupplierPerformance } from "@/features/supplier-performance/queries";
import {
  type WorkGroup,
  type WorkGroupRow,
  addTotals,
  efficiencyOf,
  groupColumns,
  hoursOf,
  productivityOf,
} from "@/features/work-logs/summary";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import { type Decimal, toDecimal } from "@/lib/money";

/** 生産、材料、在庫、購買、労務費、収益性、品質の表 */

/** 材料の単価と金額は、見られる人だけに表示する */
const ifMaterialCost = <Row,>(permissions: Permissions, columns: Column<Row>[]) =>
  canViewMaterialCost(permissions) ? columns : [];

// ---- 労務費 ------------------------------------------------

const hourlyCost = (row: { labor: Decimal; minutes: number }) =>
  row.minutes === 0 ? "" : yen(row.labor.mul(60).div(row.minutes));

const laborCostTable = (group: WorkGroup, title: string) =>
  table<WorkGroupRow & { share: string }>({
    analysis: "labor",
    title,
    columns: () => [
      ...groupColumns<WorkGroupRow & { share: string }>(group),
      ["作業時間(時間)", (row) => hoursOf(row.minutes), "number"],
      ["うち時間外(時間)", (row) => hoursOf(row.overtime), "number"],
      ["労務費(円)", (row) => yen(row.labor), "yen"],
      ["構成比(%)", (row) => row.share, "number"],
      ["1時間あたり(円)", hourlyCost, "yen"],
    ],
    load: async (range) => {
      const rows = await queries.laborCostByGroup(group)(range);
      const total = totalOf(rows, (row) => row.labor);
      return rows.map((row) => ({ ...row, share: percentOf(row.labor, total) }));
    },
    rowKey: (row) => `${row.id}-${row.note}`,
    total: (rows) => ({
      id: "",
      code: "合計",
      name: group === "DEPARTMENT" ? "合計" : "",
      note: "",
      group,
      share: "100",
      ...addTotals(rows),
    }),
    screen: { limit: 30 },
  });

// ---- 収益性 ------------------------------------------------

const profitTable = (
  title: string,
  codeLabel: string,
  nameLabel: string,
  load: (range: MonthRange) => Promise<SalesShare[]>,
) =>
  table<SalesShare>({
    analysis: "costs",
    title,
    columns: (permissions) => [
      [codeLabel, (row) => row.code],
      [nameLabel, (row) => row.name],
      ["売上高(円)", (row) => yen(row.amount), "yen"],
      ...marginColumns<SalesShare>(permissions),
    ],
    load,
    rowKey: (row) => row.id ?? "discount",
    total: (rows) => ({
      id: null,
      code: "合計",
      name: "",
      share: "",
      amount: totalOf(rows, (row) => row.amount),
      cost: totalOf(rows, (row) => row.cost),
    }),
  });

const pickColumns = <Row,>(columns: readonly Column<Row>[], labels: readonly string[]) =>
  columns.filter(([label]) => labels.includes(label));

const turnoverColumns = (
  label: string,
  usedLabel: string,
  side: (row: queries.TurnoverMonth) => queries.TurnoverMonth["material"],
): Column<queries.TurnoverMonth>[] => [
  [`${label}の月末在庫(円)`, (row) => (row.month ? yen(side(row).closing) : ""), "yen"],
  [`${usedLabel}(円)`, (row) => yen(side(row).used), "yen"],
  [`${label}の回転率(回)`, (row) => (row.month ? queries.turnoverOf(side(row)) : ""), "number"],
];

export const SUPPLY_TABLES = {
  "production-by-product": table<queries.ProductionProduct>({
    analysis: "production",
    title: "製品別の完成",
    columns: () => [
      ["製品コード", (row) => row.code],
      ["製品名", (row) => row.name],
      ["製造指示(件)", (row) => count(row.orders), "number"],
      ["うち納期内", (row) => count(row.onTime), "number"],
      ["納期遵守率(%)", (row) => percentOf(row.onTime, row.orders), "number"],
      ["指示した数", (row) => (row.id ? row.planned.toString() : ""), "number"],
      ["完成した数", (row) => (row.id ? row.completed.toString() : ""), "number"],
      ["単位", (row) => row.unit],
      ["着手から完成まで(平均日数)", (row) => row.averageDays?.toString() ?? "", "number"],
    ],
    load: queries.productionByProduct,
    rowKey: (row) => row.id,
    // 単位が異なる製品の数は、足し合わせない
    total: (rows) => ({
      ...rows[0]!,
      id: "",
      code: "合計",
      name: "",
      unit: "",
      orders: countOf(rows, (row) => row.orders),
      onTime: countOf(rows, (row) => row.onTime),
      averageDays: null,
    }),
    link: { label: "製品名", permission: "products.view", href: (row) => row.id && `/products/${row.id}` },
  }),
  "efficiency-by-month": table<queries.EfficiencyMonth>({
    analysis: "production",
    title: "月別の能率と生産性",
    columns: () => [
      ["月", monthOf],
      ["標準時間(時間)", (row) => hoursOf(row.standard), "number"],
      ["作業時間(時間)", (row) => hoursOf(row.minutes), "number"],
      ["能率(%)", efficiencyOf, "number"],
      ["うち手直し(時間)", (row) => hoursOf(row.rework), "number"],
      ["良品数", (row) => row.good.toString(), "number"],
      ["良品/時間", productivityOf, "number"],
    ],
    load: queries.efficiencyByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      minutes: countOf(rows, (row) => row.minutes),
      rework: countOf(rows, (row) => row.rework),
      standard: totalOf(rows, (row) => row.standard),
      good: totalOf(rows, (row) => row.good),
    }),
  }),
  "current-delays": table<DelayedOrder>({
    analysis: "production",
    title: "遅れている製造と、間に合わない見込みの製造(現在)",
    scope: "NOW",
    columns: () => DELAY_COLUMNS,
    load: queries.currentDelays,
    rowKey: (row) => row.id,
    screen: { hidden: ["製品コード", "数量", "受注番号", "担当部署", "状態"], limit: 30 },
    link: { label: "製造番号", permission: "productionOrders.view", href: (row) => `/production-orders/${row.id}` },
  }),
  "late-completions": table<queries.LateCompletion>({
    analysis: "production",
    title: "必要日より遅れて完成した製造",
    columns: () => [
      ["製造番号", (row) => row.number],
      ["製品コード", (row) => row.item.code],
      ["製品名", (row) => row.item.name],
      ["完成数", (row) => row.completedQuantity.toString(), "number"],
      ["単位", (row) => row.item.unit],
      ["受注番号", (row) => row.salesOrderLine?.salesOrder.number ?? ""],
      ["得意先", (row) => row.salesOrderLine?.salesOrder.customer.name ?? ""],
      ["担当部署", (row) => row.department?.name ?? ""],
      ["完成が必要な日", (row) => formatDate(row.dueDate)],
      ["完成日", (row) => row.completedOn.replaceAll("-", "/")],
      ["遅れ(日)", (row) => count(row.days), "number"],
    ],
    load: queries.lateCompletions,
    rowKey: (row) => row.id,
    screen: { hidden: ["製品コード", "受注番号"], limit: 30 },
    link: { label: "製造番号", permission: "productionOrders.view", href: (row) => `/production-orders/${row.id}` },
  }),
  "material-usage-by-month": table<queries.MaterialMonth>({
    analysis: "inventory",
    title: "月別の材料の使用",
    columns: (permissions) => [
      ["月", monthOf],
      ["使った材料(品目)", (row) => (row.month ? count(row.items) : ""), "number"],
      ["製造指示(件)", (row) => (row.month ? count(row.orders) : ""), "number"],
      ...ifMaterialCost<queries.MaterialMonth>(permissions, [
        ["使用額(円)", (row) => yen(row.used), "yen"],
        ["材料の仕入高(円)", (row) => yen(row.received), "yen"],
        ["仕入高との差(円)", (row) => yen(row.received.sub(row.used)), "yen"],
      ]),
    ],
    load: queries.materialUsageByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      items: 0,
      orders: 0,
      used: totalOf(rows, (row) => row.used),
      received: totalOf(rows, (row) => row.received),
    }),
  }),
  "material-usage-by-item": table<queries.MaterialUsage>({
    analysis: "inventory",
    title: "材料別の使用",
    columns: (permissions) => [
      ["材料コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["区分", (row) => row.category],
      ["製造指示(件)", (row) => (row.id ? count(row.orders) : ""), "number"],
      ["使用数", (row) => (row.id ? row.quantity.toString() : ""), "number"],
      ["単位", (row) => row.unit],
      ...ifMaterialCost<queries.MaterialUsage>(permissions, [
        ["平均単価(円)", (row) => (row.id ? row.amount.div(row.quantity).toDecimalPlaces(2).toString() : ""), "yen"],
        ["使用額(円)", (row) => yen(row.amount), "yen"],
        ["構成比(%)", (row) => row.share, "number"],
      ]),
    ],
    load: queries.materialUsageByItem,
    rowKey: (row) => row.id,
    total: (rows) => ({
      ...rows[0]!,
      id: "",
      code: "合計",
      name: "",
      category: "",
      unit: "",
      amount: totalOf(rows, (row) => row.amount),
      share: "100",
    }),
    screen: { limit: 50 },
    link: { label: "品名", permission: "inventory.view", href: (row) => row.id && `/inventory/${row.id}` },
  }),
  "stock-valuation": table<queries.ValuationRow>({
    analysis: "inventory",
    title: "品目別の在庫の評価",
    scope: "AS_OF",
    columns: () => [
      ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
      ["区分", (row) => row.category.name],
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["在庫数", (row) => row.onHand.toString(), "number"],
      ["単位", (row) => row.unit],
      ["評価単価(円)", (row) => row.unitCost.toDecimalPlaces(2).toString(), "yen"],
      ["在庫金額(円)", (row) => yen(row.value), "yen"],
      ["構成比(%)", (row) => row.share, "number"],
    ],
    load: (range) => queries.stockValuation(asOfDate(range)),
    rowKey: (row) => row.itemId,
    sums: ["在庫金額(円)"],
    screen: { limit: 50 },
    link: { label: "品名", permission: "inventory.view", href: (row) => `/inventory/${row.itemId}` },
  }),
  "stock-by-category": table<queries.StockCategory>({
    analysis: "inventory",
    title: "区分別の在庫金額",
    scope: "AS_OF",
    columns: () => [
      ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
      ["区分", (row) => row.name],
      ["品目", (row) => count(row.items), "number"],
      ["在庫金額(円)", (row) => yen(row.value), "yen"],
      ["構成比(%)", (row) => row.share, "number"],
    ],
    load: (range) => queries.stockByCategory(asOfDate(range)),
    rowKey: (row) => `${row.type}-${row.id}`,
    sums: ["品目", "在庫金額(円)"],
  }),
  "stock-turnover": table<queries.TurnoverMonth>({
    analysis: "inventory",
    title: "月別の在庫金額と回転率",
    columns: () => [
      ["月", monthOf],
      ...turnoverColumns("材料", "製造に使った材料", (row) => row.material),
      ...turnoverColumns("製品", "出荷・使用した製品", (row) => row.product),
    ],
    load: queries.stockTurnover,
    rowKey: (row) => row.month,
    total: (rows) => {
      const zero = toDecimal(0);
      const used = (side: "material" | "product") => ({
        opening: zero,
        closing: zero,
        used: totalOf(rows, (row) => row[side].used),
      });
      return { month: "", material: used("material"), product: used("product") };
    },
  }),
  "low-stock": table<ItemPosition>({
    analysis: "inventory",
    title: "手配が必要な品目(現在)",
    scope: "NOW",
    columns: () => [
      ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["状況", (row) => (row.shortage.gt(0) ? "安全在庫を下回る見込み" : "発注点を下回る見込み")],
      ["手持ち", (row) => row.onHand.toString(), "number"],
      ["引当", (row) => row.allocated.toString(), "number"],
      ["自由に使える数", (row) => row.available.toString(), "number"],
      ["入る予定", (row) => row.onOrder.add(row.requested).add(row.inProduction).toString(), "number"],
      ["見込み", (row) => row.projected.toString(), "number"],
      ["安全在庫", (row) => row.safetyStock.toString(), "number"],
      ["発注点", (row) => (row.type === "MATERIAL" ? row.reorderPoint.toString() : ""), "number"],
      ["不足", (row) => row.shortage.toString(), "number"],
      ["単位", (row) => row.unit],
      ["使い始める日", (row) => (row.needDate ? formatDate(row.needDate) : "")],
    ],
    load: queries.lowStock,
    rowKey: (row) => row.itemId,
    screen: { hidden: ["引当", "発注点"] },
    link: { label: "品名", permission: "inventory.view", href: (row) => `/inventory/${row.itemId}` },
  }),
  "reorder-suggestions": table<Suggestion>({
    analysis: "inventory",
    title: "材料の手配の提案(現在)",
    scope: "NOW",
    columns: (permissions) => suggestionColumns(canViewMaterialCost(permissions)),
    load: queries.reorderSuggestions,
    rowKey: (row) => row.position.itemId,
    sums: ["見込みの金額"],
    screen: {
      hidden: ["材質・仕様", "区分", "調達日数", "引当", "計画中の所要", "発注残", "依頼中", "見込み", "安全在庫", "発注点", "標準仕入単価", "安全在庫を下回る日"],
    },
    link: {
      label: "品名",
      permission: "inventory.view",
      href: (row) => `/inventory/${row.position.itemId}`,
    },
  }),
  "purchases-by-item": table<queries.PurchaseItem>({
    analysis: "purchasing",
    title: "品目別の仕入",
    columns: () => [
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["区分", (row) => row.category],
      ["入荷(回)", (row) => count(row.receipts), "number"],
      ["受入数", (row) => row.quantity.toString(), "number"],
      ["単位", (row) => row.unit],
      ["最低単価(円)", (row) => row.low.toString(), "yen"],
      ["最高単価(円)", (row) => row.high.toString(), "yen"],
      ["仕入高(円)", (row) => yen(row.amount), "yen"],
      ["構成比(%)", (row) => row.share, "number"],
    ],
    load: queries.purchasesByItem,
    rowKey: (row) => `${row.id}-${row.name}-${row.unit}`,
    sums: ["入荷(回)", "仕入高(円)"],
    screen: { limit: 50 },
    link: {
      label: "品名",
      permission: "inventory.view",
      href: (row) => row.id && `/inventory/${row.id}`,
    },
  }),
  "open-purchase-lines": table<queries.OpenPurchaseLine>({
    analysis: "purchasing",
    title: "発注残の明細(現在)",
    scope: "NOW",
    columns: (permissions) => [
      ["発注番号", (row) => row.purchaseOrder.number],
      ["発注日", (row) => formatDate(row.purchaseOrder.orderDate)],
      ["仕入先", (row) => row.purchaseOrder.supplier.name],
      ["発注の区分", (row) => PURCHASE_ORDER_TYPE_LABELS[row.purchaseOrder.type]],
      ["品目コード", (row) => row.item?.code ?? ""],
      ["品名", (row) => row.name],
      ["発注数", (row) => row.quantity.toString(), "number"],
      ["未入荷数", (row) => row.remaining.toString(), "number"],
      ["単位", (row) => row.unit],
      ["納期", (row) => formatDate(row.dueDate)],
      ["遅れ(日)", (row) => count(row.lateDays), "number"],
      ...ifMaterialCost<queries.OpenPurchaseLine>(permissions, [["発注残高(円)", (row) => yen(row.amount), "yen"]]),
    ],
    load: () => queries.openPurchaseLines(),
    rowKey: (row) => row.id,
    sums: ["発注残高(円)"],
    screen: { hidden: ["発注日", "発注の区分", "品目コード"], limit: 50 },
    link: {
      label: "発注番号",
      permission: "purchaseOrders.view",
      href: (row) => `/purchase-orders/${row.purchaseOrder.id}`,
    },
  }),
  "supplier-performance": table<SupplierPerformance>({
    analysis: "purchasing",
    title: "仕入先の評価",
    columns: (permissions) => supplierPerformanceColumns(canViewMaterialCost(permissions)),
    load: queries.supplierPerformance,
    rowKey: (row) => row.id,
    screen: { hidden: ["仕入先コード", "区分", "うち納期内", "不良のあった明細"] },
    link: { label: "仕入先名", permission: "suppliers.view", href: (row) => `/suppliers/${row.id}` },
  }),
  "labor-cost-by-month": table<queries.LaborCostMonth>({
    analysis: "labor",
    title: "月別の労務費",
    columns: () => [
      ["月", monthOf],
      ["作業時間(時間)", (row) => hoursOf(row.minutes), "number"],
      ["うち時間外(時間)", (row) => hoursOf(row.overtime), "number"],
      ["労務費(円)", (row) => yen(row.labor), "yen"],
      ["1時間あたり(円)", hourlyCost, "yen"],
      ["売上高(円)", (row) => yen(row.sales), "yen"],
      ["売上高に対する割合(%)", (row) => percentOf(row.labor, row.sales), "number"],
    ],
    load: queries.laborCostByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      minutes: countOf(rows, (row) => row.minutes),
      overtime: countOf(rows, (row) => row.overtime),
      labor: totalOf(rows, (row) => row.labor),
      sales: totalOf(rows, (row) => row.sales),
    }),
  }),
  "labor-cost-by-department": laborCostTable("DEPARTMENT", "部署別の労務費"),
  "labor-cost-by-employee": laborCostTable("EMPLOYEE", "社員別の労務費"),
  "labor-cost-by-product": laborCostTable("PRODUCT", "製品別の労務費"),
  "labor-cost-by-order": laborCostTable("ORDER", "製造指示別の労務費"),
  "costs-by-order": table<CostListRow>({
    analysis: "costs",
    title: "製造指示別の原価(完成した製造)",
    columns: () => COST_COLUMNS.filter(([label]) => label !== "状態"),
    load: queries.completedCosts,
    rowKey: (row) => row.id,
    sums: ["見込み材料費", "見込み労務費", "見込み経費", "見込み外注費", "見込み原価", "実際材料費", "実際労務費", "実際経費", "実際外注費", "実際原価", "差異", "完成数の販売金額", "粗利"],
    screen: {
      hidden: ["製品コード", "受注番号", "得意先名", "製造数", "見込み材料費", "見込み労務費", "見込み経費", "見込み外注費", "差異率(%)", "単位あたり実際原価", "標準原価", "完成数の販売金額", "販売金額の根拠", "粗利", "粗利率(%)"],
      limit: 30,
    },
    link: { label: "製造番号", permission: "costs.view", href: (row) => `/costs/${row.id}` },
  }),
  "profit-by-order": table<CostListRow>({
    analysis: "costs",
    title: "製造指示別の収益(粗利率の低い順)",
    columns: () =>
      pickColumns(COST_COLUMNS, [
        "製造番号",
        "製品コード",
        "製品名",
        "受注番号",
        "得意先名",
        "完成日",
        "完成数",
        "完成数の販売金額",
        "販売金額の根拠",
        "実際原価",
        "粗利",
        "粗利率(%)",
      ]),
    load: queries.profitByOrder,
    rowKey: (row) => row.id,
    sums: ["完成数の販売金額", "実際原価", "粗利"],
    screen: { hidden: ["製品コード", "受注番号", "完成日"], limit: 30 },
    link: { label: "製造番号", permission: "costs.view", href: (row) => `/costs/${row.id}` },
  }),
  "profit-by-customer": profitTable("得意先別の粗利(大きい順)", "得意先コード", "得意先", queries.profitByCustomer),
  "profit-by-product": profitTable("製品別の粗利(大きい順)", "製品コード", "製品", queries.profitByProduct),
  "defect-reports": table<queries.DefectReportLine>({
    analysis: "quality",
    title: "不適合の報告",
    columns: () => DEFECT_REPORT_COLUMNS,
    load: queries.defectReportsIn,
    rowKey: (row) => row.id,
    screen: {
      hidden: ["品目コード", "検査番号", "製造番号", "得意先", "仕入先", "不適合の内容", "報告した人", "原因", "扱いの補足", "対策の件数", "確認済の対策"],
      limit: 30,
    },
    link: { label: "不適合番号", permission: "inspections.view", href: (row) => `/defect-reports/${row.id}` },
  }),
};
