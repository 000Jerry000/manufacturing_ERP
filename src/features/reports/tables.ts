import "server-only";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { marginColumns } from "@/features/reports/columns";
import {
  type ReportTableDefinition,
  count,
  countOf,
  hours,
  monthOf,
  table,
  totalOf,
  yen,
} from "@/features/reports/definition";
import { OPERATION_TABLES } from "@/features/reports/operations-tables";
import { type MonthRange, asOfDate, rangeLabel } from "@/features/reports/period";
import * as queries from "@/features/reports/queries";
import { SUPPLY_TABLES } from "@/features/reports/supply-tables";
import { TRADE_TABLES } from "@/features/reports/trade-tables";
import { getCompanySetting } from "@/features/settings/service";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

/** 経営分析と帳票の表。画面の表と CSV・Excel・PDF の出力で、同じ定義を使う */

const shareTable = (
  title: string,
  codeLabel: string,
  nameLabel: string,
  load: (range: MonthRange) => Promise<queries.SalesShare[]>,
  { hasQuantity, ...options }: Pick<ReportTableDefinition<queries.SalesShare>, "link" | "screen"> & { hasQuantity?: boolean },
) =>
  table<queries.SalesShare>({
    analysis: "sales",
    title,
    columns: (permissions) => [
      [codeLabel, (row) => row.code],
      [nameLabel, (row) => row.name],
      ...(hasQuantity
        ? ([["販売数", (row) => row.quantity?.toString() ?? "", "number"]] as Column<queries.SalesShare>[])
        : []),
      ["売上高(円)", (row) => yen(row.amount), "yen"],
      ["構成比(%)", (row) => row.share, "number"],
      ...marginColumns<queries.SalesShare>(permissions),
    ],
    load,
    rowKey: (row) => row.id ?? "discount",
    total: (rows) => ({
      id: null,
      code: "合計",
      name: "",
      amount: totalOf(rows, (row) => row.amount),
      cost: totalOf(rows, (row) => row.cost),
      share: rows.length > 0 ? "100" : "",
    }),
    ...options,
  });

export const REPORT_TABLES = {
  ...OPERATION_TABLES,
  ...TRADE_TABLES,
  ...SUPPLY_TABLES,
  "sales-by-month": table<queries.SalesMonth>({
    analysis: "sales",
    title: "月別の売上",
    columns: (permissions) => [
      ["月", monthOf],
      ["売上高(円)", (row) => yen(row.amount), "yen"],
      ["うち返品・値引(円)", (row) => yen(row.adjustments), "yen"],
      ...marginColumns<queries.SalesMonth>(permissions),
    ],
    load: queries.salesByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      amount: totalOf(rows, (row) => row.amount),
      cost: totalOf(rows, (row) => row.cost),
      adjustments: totalOf(rows, (row) => row.adjustments),
    }),
  }),
  "sales-by-year": table<queries.SalesYear>({
    analysis: "sales",
    title: "年度別の売上(全期間)",
    scope: "ALL",
    columns: (permissions) => [
      ["年度", (row) => `${row.year}年度${row.isCurrent ? "(進行中)" : ""}`],
      ["期間", (row) => rangeLabel(row.range)],
      ["売上高(円)", (row) => yen(row.amount), "yen"],
      ["前年度からの増減(%)", (row) => row.growth, "number"],
      ["うち返品・値引(円)", (row) => yen(row.adjustments), "yen"],
      ...marginColumns<queries.SalesYear>(permissions),
    ],
    load: async () => queries.salesByYear((await getCompanySetting()).fiscalYearStartMonth),
    rowKey: (row) => String(row.year),
  }),
  "sales-by-customer": shareTable("得意先別の売上", "得意先コード", "得意先", queries.salesByCustomer, {
    link: { label: "得意先", permission: "customers.view", href: (row) => row.id && `/customers/${row.id}` },
  }),
  "sales-by-product": shareTable("製品別の売上", "製品コード", "製品", queries.salesByProduct, {
    hasQuantity: true,
    link: { label: "製品", permission: "products.view", href: (row) => row.id && `/products/${row.id}` },
  }),
  "sales-by-category": shareTable("製品の区分別の売上", "区分コード", "区分", queries.salesByProductCategory, {
    screen: { hidden: ["区分コード"] },
  }),
  "orders-by-month": table<queries.OrderMonth>({
    analysis: "orders",
    title: "月別の受注",
    columns: () => [
      ["月", monthOf],
      ["受注件数", (row) => count(row.count), "number"],
      ["受注高(円)", (row) => yen(row.amount), "yen"],
    ],
    load: queries.ordersByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      count: countOf(rows, (row) => row.count),
      amount: totalOf(rows, (row) => row.amount),
    }),
  }),
  "backlog-by-customer": table<queries.BacklogCustomer>({
    analysis: "orders",
    title: "得意先別の受注残(現在)",
    scope: "NOW",
    columns: () => [
      ["得意先コード", (row) => row.code],
      ["得意先", (row) => row.name],
      ["受注件数", (row) => count(row.orders), "number"],
      ["受注残高(円)", (row) => yen(row.amount), "yen"],
      ["うち納期遅れ(円)", (row) => yen(row.lateAmount), "yen"],
      ["最も早い納期", (row) => row.nextDueDate.replaceAll("-", "/")],
    ],
    load: () => queries.backlogByCustomer(),
    rowKey: (row) => row.id,
    total: (rows) => ({
      id: "",
      code: "合計",
      name: "",
      orders: countOf(rows, (row) => row.orders),
      amount: totalOf(rows, (row) => row.amount),
      lateAmount: totalOf(rows, (row) => row.lateAmount),
      nextDueDate: "",
    }),
    link: { label: "得意先", permission: "customers.view", href: (row) => `/customers/${row.id}` },
  }),
  "production-by-month": table<queries.ProductionMonth>({
    analysis: "production",
    title: "月別の生産",
    columns: () => [
      ["月", monthOf],
      ["完成件数", (row) => count(row.completed), "number"],
      ["うち納期内", (row) => count(row.onTime), "number"],
      ["納期遵守率(%)", (row) => queries.percentOf(row.onTime, row.completed), "number"],
      ["作業時間(時間)", (row) => hours(row.minutes), "number"],
      ["延べ加工数", (row) => row.processed.toString(), "number"],
      ["不良数", (row) => row.defects.toString(), "number"],
      ["不良率(%)", (row) => queries.defectRateOf(row.defects, row.processed), "number"],
    ],
    load: queries.productionByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      completed: countOf(rows, (row) => row.completed),
      onTime: countOf(rows, (row) => row.onTime),
      minutes: countOf(rows, (row) => row.minutes),
      processed: totalOf(rows, (row) => row.processed),
      defects: totalOf(rows, (row) => row.defects),
    }),
  }),
  "production-by-process": table<queries.ProductionProcess>({
    analysis: "production",
    title: "工程別の稼働と不良",
    columns: () => [
      ["工程", (row) => row.name],
      ["作業時間(時間)", (row) => hours(row.minutes), "number"],
      ["能力(時間)", (row) => hours(row.capacityMinutes), "number"],
      ["稼働率(%)", (row) => queries.percentOf(row.minutes, row.capacityMinutes), "number"],
      ["加工数", (row) => row.processed.toString(), "number"],
      ["不良数", (row) => row.defects.toString(), "number"],
      ["不良率(%)", (row) => queries.defectRateOf(row.defects, row.processed), "number"],
    ],
    load: (range) => queries.productionByProcess(range),
    rowKey: (row) => row.id,
  }),
  "defects-by-type": table<queries.DefectRow>({
    analysis: "production",
    title: "不良の分類",
    columns: () => [
      ["分類", (row) => row.name],
      ["不良数", (row) => row.quantity.toString(), "number"],
      ["構成比(%)", (row) => row.share, "number"],
    ],
    load: queries.defectsByType,
    rowKey: (row) => row.id,
  }),
  "purchases-by-month": table<queries.PurchaseMonth>({
    analysis: "purchasing",
    title: "月別の仕入",
    columns: () => [
      ["月", monthOf],
      ["入荷件数", (row) => count(row.count), "number"],
      ["仕入高(円)", (row) => yen(row.amount), "yen"],
    ],
    load: queries.purchasesByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      count: countOf(rows, (row) => row.count),
      amount: totalOf(rows, (row) => row.amount),
    }),
  }),
  "purchases-by-supplier": table<queries.PurchaseSupplier>({
    analysis: "purchasing",
    title: "仕入先別の仕入と納期",
    columns: () => [
      ["仕入先コード", (row) => row.code],
      ["仕入先", (row) => row.name],
      ["仕入高(円)", (row) => yen(row.amount), "yen"],
      ["構成比(%)", (row) => row.share, "number"],
      ["入荷した明細", (row) => count(row.lines), "number"],
      ["うち納期内", (row) => count(row.onTime), "number"],
      ["納期遵守率(%)", (row) => queries.percentOf(row.onTime, row.lines), "number"],
      ["不合格のあった明細", (row) => count(row.rejected), "number"],
    ],
    load: queries.purchasesBySupplier,
    rowKey: (row) => row.id,
    total: (rows) => ({
      id: "",
      code: "合計",
      name: "",
      amount: totalOf(rows, (row) => row.amount),
      share: rows.length > 0 ? "100" : "",
      lines: countOf(rows, (row) => row.lines),
      onTime: countOf(rows, (row) => row.onTime),
      rejected: countOf(rows, (row) => row.rejected),
    }),
    link: { label: "仕入先", permission: "suppliers.view", href: (row) => `/suppliers/${row.id}` },
  }),
  "stock-by-item": table<queries.StockItem>({
    analysis: "inventory",
    title: "品目別の在庫金額(現在)",
    scope: "NOW",
    columns: () => [
      ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["在庫数", (row) => row.onHand.toString(), "number"],
      ["単位", (row) => row.unit],
      ["在庫金額(円)", (row) => yen(row.value), "yen"],
    ],
    load: () => queries.stockByItem(),
    rowKey: (row) => row.itemId,
    link: { label: "品名", permission: "inventory.view", href: (row) => `/inventory/${row.itemId}` },
  }),
  "slow-moving-stock": table<queries.SlowStock>({
    analysis: "inventory",
    title: "滞留している在庫(現在)",
    scope: "NOW",
    columns: () => [
      ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["在庫数", (row) => row.onHand.toString(), "number"],
      ["単位", (row) => row.unit],
      ["在庫金額(円)", (row) => yen(row.value), "yen"],
      ["最後の出庫", (row) => (row.lastOut ? formatDate(row.lastOut) : "出庫なし")],
      ["経過日数", (row) => count(row.days), "number"],
    ],
    load: () => queries.slowMovingStock(),
    rowKey: (row) => row.itemId,
    link: { label: "品名", permission: "inventory.view", href: (row) => `/inventory/${row.itemId}` },
  }),
  "receivable-aging": table<queries.AgingRow>({
    analysis: "receivables",
    title: "得意先別の未回収の請求",
    scope: "AS_OF",
    columns: () => [
      ["得意先コード", (row) => row.code],
      ["得意先", (row) => row.name],
      ["未回収額(円)", (row) => yen(row.total), "yen"],
      ...queries.AGING_BUCKETS.map(
        (label, index): Column<queries.AgingRow> => [`${label}(円)`, (row) => yen(row.buckets[index]!), "yen"],
      ),
    ],
    load: (range) => queries.receivableAging(asOfDate(range)),
    rowKey: (row) => row.id,
    total: (rows) => ({
      id: "",
      code: "合計",
      name: "",
      total: totalOf(rows, (row) => row.total),
      buckets: queries.AGING_BUCKETS.map((_, index) => totalOf(rows, (row) => row.buckets[index]!)),
    }),
    link: {
      label: "得意先",
      permission: "invoices.view",
      href: (row) => `/invoices/receivables/${row.id}`,
    },
  }),
};

export type ReportTableKey = keyof typeof REPORT_TABLES;
