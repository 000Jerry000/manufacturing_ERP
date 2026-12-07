import "server-only";
import { canViewMaterialCost, canViewStockCost } from "@/features/items/access";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { type MonthRange, rangeLabel } from "@/features/reports/period";
import * as queries from "@/features/reports/queries";
import { getCompanySetting } from "@/features/settings/service";
import { DEFECT_TYPE_LABELS } from "@/features/work-logs/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import { type Decimal, sum } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { monthLabel } from "@/lib/work-calendar";

/** 経営分析の表。画面の表と CSV・Excel の出力で、同じ定義を使う */

type Permissions = ReadonlySet<Permission>;

const canViewReports = (permissions: Permissions) => permissions.has("reports.view");

/** 表を出力できる人。売上の集計だけは、売上の画面からも使う */
export const REPORTS = {
  sales: {
    label: "売上",
    href: "/reports",
    allowed: (permissions: Permissions) => canViewReports(permissions) || permissions.has("sales.view"),
  },
  orders: { label: "受注", href: "/reports/orders", allowed: canViewReports },
  production: { label: "生産", href: "/reports/production", allowed: canViewReports },
  purchasing: {
    label: "購買",
    href: "/reports/purchasing",
    allowed: (permissions: Permissions) => canViewReports(permissions) && canViewMaterialCost(permissions),
  },
  inventory: {
    label: "在庫",
    href: "/reports/inventory",
    allowed: (permissions: Permissions) =>
      canViewReports(permissions) &&
      canViewStockCost(permissions, "MATERIAL") &&
      canViewStockCost(permissions, "PRODUCT"),
  },
  receivables: { label: "売掛金", href: "/reports/receivables", allowed: canViewReports },
} satisfies Record<string, { label: string; href: string; allowed: (permissions: Permissions) => boolean }>;

export type ReportKey = keyof typeof REPORTS;

export type ReportTableDefinition<Row> = {
  report: ReportKey;
  title: string;
  columns: (permissions: Permissions) => readonly Column<Row>[];
  load: (range: MonthRange) => Promise<Row[]>;
  rowKey: (row: Row) => string;
  /** 合計の行。画面だけに表示し、出力には含めない */
  total?: (rows: Row[]) => Row;
  /** 関連する画面へのリンクを付ける列 */
  link?: { label: string; permission: Permission; href: (row: Row) => string | null };
};

const table = <Row>(definition: ReportTableDefinition<Row>) => definition;

const yen = (value: Decimal) => value.toDecimalPlaces(0).toString();
const count = (value: number) => String(value);
const hours = (minutes: number) => (minutes / 60).toFixed(1);
const totalOf = <Row>(rows: Row[], value: (row: Row) => Decimal) => sum(rows.map(value));
const countOf = <Row>(rows: Row[], value: (row: Row) => number) => rows.reduce((total, row) => total + value(row), 0);

type Amounts = { amount: Decimal; cost: Decimal };

/** 原価と粗利は、原価を見られる人だけに表示する */
const marginColumns = <Row extends Amounts>(permissions: Permissions): readonly Column<Row>[] =>
  permissions.has("costs.view")
    ? [
        ["売上原価(円)", (row) => yen(row.cost), "number"],
        ["粗利(円)", (row) => yen(row.amount.sub(row.cost)), "number"],
        ["粗利率(%)", (row) => queries.percentOf(row.amount.sub(row.cost), row.amount), "number"],
      ]
    : [];

const shareTable = (
  title: string,
  codeLabel: string,
  nameLabel: string,
  load: (range: MonthRange) => Promise<queries.SalesShare[]>,
  link: ReportTableDefinition<queries.SalesShare>["link"],
) =>
  table<queries.SalesShare>({
    report: "sales",
    title,
    columns: (permissions) => [
      [codeLabel, (row) => row.code],
      [nameLabel, (row) => row.name],
      ["売上高(円)", (row) => yen(row.amount), "number"],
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
    link,
  });

const monthOf = (row: { month: string }) => (row.month ? monthLabel(row.month) : "合計");

export const REPORT_TABLES = {
  "sales-by-month": table<queries.SalesMonth>({
    report: "sales",
    title: "月別の売上",
    columns: (permissions) => [
      ["月", monthOf],
      ["売上高(円)", (row) => yen(row.amount), "number"],
      ["うち返品・値引(円)", (row) => yen(row.adjustments), "number"],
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
    report: "sales",
    title: "年度別の売上(全期間)",
    columns: (permissions) => [
      ["年度", (row) => `${row.year}年度${row.isCurrent ? "(進行中)" : ""}`],
      ["期間", (row) => rangeLabel(row.range)],
      ["売上高(円)", (row) => yen(row.amount), "number"],
      ["前年度からの増減(%)", (row) => row.growth, "number"],
      ["うち返品・値引(円)", (row) => yen(row.adjustments), "number"],
      ...marginColumns<queries.SalesYear>(permissions),
    ],
    load: async () => queries.salesByYear((await getCompanySetting()).fiscalYearStartMonth),
    rowKey: (row) => String(row.year),
  }),
  "sales-by-customer": shareTable("得意先別の売上", "得意先コード", "得意先", queries.salesByCustomer, {
    label: "得意先",
    permission: "customers.view",
    href: (row) => row.id && `/customers/${row.id}`,
  }),
  "sales-by-product": shareTable("製品別の売上", "製品コード", "製品", queries.salesByProduct, {
    label: "製品",
    permission: "products.view",
    href: (row) => row.id && `/products/${row.id}`,
  }),
  "orders-by-month": table<queries.OrderMonth>({
    report: "orders",
    title: "月別の受注",
    columns: () => [
      ["月", monthOf],
      ["受注件数", (row) => count(row.count), "number"],
      ["受注高(円)", (row) => yen(row.amount), "number"],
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
    report: "orders",
    title: "得意先別の受注残(現在)",
    columns: () => [
      ["得意先コード", (row) => row.code],
      ["得意先", (row) => row.name],
      ["受注件数", (row) => count(row.orders), "number"],
      ["受注残高(円)", (row) => yen(row.amount), "number"],
      ["うち納期遅れ(円)", (row) => yen(row.lateAmount), "number"],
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
    report: "production",
    title: "月別の生産",
    columns: () => [
      ["月", monthOf],
      ["完成件数", (row) => count(row.completed), "number"],
      ["うち納期内", (row) => count(row.onTime), "number"],
      ["納期遵守率(%)", (row) => queries.percentOf(row.onTime, row.completed), "number"],
      ["作業時間(時間)", (row) => hours(row.minutes), "number"],
      ["延べ加工数", (row) => row.processed.toString(), "number"],
      ["不良数", (row) => row.defects.toString(), "number"],
      ["不良率(%)", (row) => queries.percentOf(row.defects, row.processed), "number"],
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
    report: "production",
    title: "工程別の稼働と不良",
    columns: () => [
      ["工程", (row) => row.name],
      ["作業時間(時間)", (row) => hours(row.minutes), "number"],
      ["能力(時間)", (row) => hours(row.capacityMinutes), "number"],
      ["稼働率(%)", (row) => queries.percentOf(row.minutes, row.capacityMinutes), "number"],
      ["加工数", (row) => row.processed.toString(), "number"],
      ["不良数", (row) => row.defects.toString(), "number"],
      ["不良率(%)", (row) => queries.percentOf(row.defects, row.processed), "number"],
    ],
    load: (range) => queries.productionByProcess(range),
    rowKey: (row) => row.id,
  }),
  "defects-by-type": table<queries.DefectRow>({
    report: "production",
    title: "不良の種類",
    columns: () => [
      ["種類", (row) => DEFECT_TYPE_LABELS[row.type]],
      ["不良数", (row) => row.quantity.toString(), "number"],
      ["構成比(%)", (row) => row.share, "number"],
    ],
    load: queries.defectsByType,
    rowKey: (row) => row.type,
  }),
  "purchases-by-month": table<queries.PurchaseMonth>({
    report: "purchasing",
    title: "月別の仕入",
    columns: () => [
      ["月", monthOf],
      ["入荷件数", (row) => count(row.count), "number"],
      ["仕入高(円)", (row) => yen(row.amount), "number"],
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
    report: "purchasing",
    title: "仕入先別の仕入と納期",
    columns: () => [
      ["仕入先コード", (row) => row.code],
      ["仕入先", (row) => row.name],
      ["仕入高(円)", (row) => yen(row.amount), "number"],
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
    report: "inventory",
    title: "品目別の在庫金額(現在)",
    columns: () => [
      ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["在庫数", (row) => row.onHand.toString(), "number"],
      ["単位", (row) => row.unit],
      ["在庫金額(円)", (row) => yen(row.value), "number"],
    ],
    load: () => queries.stockByItem(),
    rowKey: (row) => row.itemId,
    link: { label: "品名", permission: "inventory.view", href: (row) => `/inventory/${row.itemId}` },
  }),
  "slow-moving-stock": table<queries.SlowStock>({
    report: "inventory",
    title: `滞留している在庫(${queries.SLOW_MOVING_DAYS}日以上出庫なし)`,
    columns: () => [
      ["種類", (row) => ITEM_TYPE_LABELS[row.type]],
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ["在庫数", (row) => row.onHand.toString(), "number"],
      ["単位", (row) => row.unit],
      ["在庫金額(円)", (row) => yen(row.value), "number"],
      ["最後の出庫", (row) => (row.lastOut ? formatDate(row.lastOut) : "出庫なし")],
      ["経過日数", (row) => count(row.days), "number"],
    ],
    load: () => queries.slowMovingStock(),
    rowKey: (row) => row.itemId,
    link: { label: "品名", permission: "inventory.view", href: (row) => `/inventory/${row.itemId}` },
  }),
  "receivable-aging": table<queries.AgingRow>({
    report: "receivables",
    title: "得意先別の未回収の請求",
    columns: () => [
      ["得意先コード", (row) => row.code],
      ["得意先", (row) => row.name],
      ["未回収額(円)", (row) => yen(row.total), "number"],
      ...queries.AGING_BUCKETS.map(
        (label, index): Column<queries.AgingRow> => [`${label}(円)`, (row) => yen(row.buckets[index]!), "number"],
      ),
    ],
    load: () => queries.receivableAging(),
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
