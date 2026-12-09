import "server-only";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/schema";
import { count, countOf, monthOf, table, totalOf, yen } from "@/features/reports/definition";
import { asOfDate } from "@/features/reports/period";
import { type BacklogLine, backlogLines, percentOf } from "@/features/reports/queries";
import * as queries from "@/features/reports/trade-queries";
import type { Column } from "@/lib/audit";
import { businessToday, formatDate } from "@/lib/format";
import { Decimal, toDecimal } from "@/lib/money";
import { monthLabel } from "@/lib/work-calendar";

/** 売上の前年比、見積、受注残、請求と入金の表 */

const slash = (isoDate: string) => isoDate.replaceAll("-", "/");

/** 平均の日数。対象がなければ空欄 */
const averageDays = (days: number, whole: number) =>
  whole === 0 ? "" : toDecimal(days).div(whole).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toString();

const conversionColumns = <Row extends queries.Conversion>(): readonly Column<Row>[] => [
  ["提出(件)", (row) => count(row.submitted), "number"],
  ["受注(件)", (row) => count(row.ordered), "number"],
  ["失注(件)", (row) => count(row.lost), "number"],
  ["返事待ち(件)", (row) => count(row.submitted - row.ordered - row.lost), "number"],
  ["受注率(%)", (row) => percentOf(row.ordered, row.submitted), "number"],
  ["提出額(円)", (row) => yen(row.submittedAmount), "yen"],
  ["受注額(円)", (row) => yen(row.orderedAmount), "yen"],
  ["金額の受注率(%)", (row) => percentOf(row.orderedAmount, row.submittedAmount), "number"],
  ["受注までの日数(平均)", (row) => averageDays(row.days, row.ordered), "number"],
];

export const conversionTotal = (rows: queries.Conversion[]): queries.Conversion => ({
  submitted: countOf(rows, (row) => row.submitted),
  ordered: countOf(rows, (row) => row.ordered),
  lost: countOf(rows, (row) => row.lost),
  submittedAmount: totalOf(rows, (row) => row.submittedAmount),
  orderedAmount: totalOf(rows, (row) => row.orderedAmount),
  days: countOf(rows, (row) => row.days),
});

const collectionColumns = <Row extends queries.Collection>(): readonly Column<Row>[] => [
  ["期限を迎えた請求(件)", (row) => count(row.invoices), "number"],
  ["請求額(円)", (row) => yen(row.billed), "yen"],
  ["回収額(円)", (row) => yen(row.collected), "yen"],
  ["回収率(%)", (row) => percentOf(row.collected, row.billed), "number"],
  ["うち期限内(円)", (row) => yen(row.onTime), "yen"],
  ["期限内の回収率(%)", (row) => percentOf(row.onTime, row.billed), "number"],
  ["未回収(円)", (row) => yen(row.billed.sub(row.collected)), "yen"],
  ["入金の遅れ(平均日数)", (row) => averageDays(row.lateDays, row.paid), "number"],
];

/** 前年と比べられない月では、前年と増減の欄を空ける */
const compared = (value: (row: queries.YearOverYearRow) => Decimal) => (row: queries.YearOverYearRow) =>
  row.isCurrent || row.previousAmount.lte(0) ? "" : yen(value(row));

export const TRADE_TABLES = {
  "sales-year-over-year": table<queries.YearOverYearRow>({
    analysis: "sales",
    title: "前年同月との比較(導入前の売上を含む)",
    columns: (permissions) => [
      ["月", (row) => (row.month ? `${monthLabel(row.month)}${row.isCurrent ? "(進行中)" : ""}` : "合計(前年と比べられる月)")],
      ["売上高(円)", (row) => yen(row.amount), "yen"],
      ["前年同月の売上高(円)", (row) => (row.previousAmount.gt(0) ? yen(row.previousAmount) : ""), "yen"],
      ["増減(円)", compared((row) => row.amount.sub(row.previousAmount)), "yen"],
      ["増減率(%)", queries.growthOf, "number"],
      ...(permissions.has("costs.view")
        ? ([
            ["粗利(円)", (row) => yen(row.amount.sub(row.cost)), "yen"],
            [
              "前年同月の粗利(円)",
              (row) => (row.previousAmount.gt(0) ? yen(row.previousAmount.sub(row.previousCost)) : ""),
              "yen",
            ],
            [
              "粗利の増減(円)",
              compared((row) => row.amount.sub(row.cost).sub(row.previousAmount.sub(row.previousCost))),
              "yen",
            ],
          ] as Column<queries.YearOverYearRow>[])
        : []),
    ],
    load: (range) => queries.salesYearOverYear(range),
    rowKey: (row) => row.month,
    total: queries.comparableTotal,
  }),
  "quotations-by-month": table<queries.QuotationMonth>({
    analysis: "orders",
    title: "月別の見積と受注(提出した月)",
    columns: () => [["月", monthOf], ...conversionColumns<queries.QuotationMonth>()],
    load: queries.quotationsByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({ month: "", ...conversionTotal(rows) }),
  }),
  "quotations-by-customer": table<queries.QuotationGroup>({
    analysis: "orders",
    title: "得意先別の見積と受注",
    columns: () => [
      ["得意先コード", (row) => row.code],
      ["得意先", (row) => row.name],
      ...conversionColumns<queries.QuotationGroup>(),
    ],
    load: queries.quotationsByCustomer,
    rowKey: (row) => row.id,
    total: (rows) => ({ id: "", code: "合計", name: "", ...conversionTotal(rows) }),
    screen: { hidden: ["得意先コード"] },
    link: { label: "得意先", permission: "customers.view", href: (row) => row.id && `/customers/${row.id}` },
  }),
  "quotations-by-rep": table<queries.QuotationGroup>({
    analysis: "orders",
    title: "営業担当別の見積と受注",
    columns: () => [["営業担当", (row) => row.name], ...conversionColumns<queries.QuotationGroup>()],
    load: queries.quotationsByRep,
    rowKey: (row) => row.id || "none",
    total: (rows) => ({ id: "", code: "", name: "合計", ...conversionTotal(rows) }),
  }),
  "lost-quotations": table<queries.SubmittedQuotation>({
    analysis: "orders",
    title: "失注した見積と理由",
    columns: () => [
      ["見積番号", (row) => row.number],
      ["提出日", (row) => slash(row.submittedOn)],
      ["得意先", (row) => row.customer.name],
      ["件名", (row) => row.subject],
      ["営業担当", (row) => row.salesRep?.name ?? ""],
      ["見積額(円)", (row) => yen(row.subtotal), "yen"],
      ["失注の理由", (row) => row.lostReason],
    ],
    load: queries.lostQuotations,
    rowKey: (row) => row.id,
    sums: ["見積額(円)"],
    link: { label: "見積番号", permission: "quotations.view", href: (row) => `/quotations/${row.id}` },
  }),
  "backlog-lines": table<BacklogLine>({
    analysis: "orders",
    title: "受注残の明細(現在)",
    scope: "NOW",
    columns: () => [
      ["受注番号", (row) => row.number],
      ["受注日", (row) => formatDate(row.orderDate)],
      ["得意先", (row) => row.customer.name],
      ["製品コード", (row) => row.item.code],
      ["製品名", (row) => row.item.name],
      ["受注数", (row) => row.quantity.toString(), "number"],
      ["未出荷数", (row) => row.remaining.toString(), "number"],
      ["単位", (row) => row.item.unit],
      ["納期", (row) => slash(row.dueDate)],
      ["遅れ(日)", (row) => count(lateDaysOf(row.dueDate)), "number"],
      ["受注残高(円)", (row) => yen(row.amount), "yen"],
    ],
    load: () => backlogLines(),
    rowKey: (row) => row.key,
    sums: ["受注残高(円)"],
    screen: { hidden: ["受注日", "製品コード"], limit: 50 },
    link: { label: "受注番号", permission: "salesOrders.view", href: (row) => `/sales-orders/${row.orderId}` },
  }),
  "open-invoices": table<queries.OpenInvoice>({
    analysis: "receivables",
    title: "入金が残っている請求",
    scope: "AS_OF",
    columns: () => [
      ["請求番号", (row) => row.number],
      ["得意先コード", (row) => row.customer.code],
      ["得意先", (row) => row.customer.name],
      ["請求日", (row) => formatDate(row.issueDate)],
      ["支払期限", (row) => formatDate(row.dueDate)],
      ["期限からの日数", (row) => count(row.lateDays), "number"],
      ["請求額(円)", (row) => yen(row.totalAmount), "yen"],
      ["入金済(円)", (row) => yen(row.paidAmount), "yen"],
      ["未回収(円)", (row) => yen(row.totalAmount.sub(row.paidAmount)), "yen"],
    ],
    load: (range) => queries.openInvoices(asOfDate(range)),
    rowKey: (row) => row.id,
    sums: ["請求額(円)", "入金済(円)", "未回収(円)"],
    screen: { limit: 50 },
    link: { label: "請求番号", permission: "invoices.view", href: (row) => `/invoices/${row.id}` },
  }),
  "collections-by-month": table<queries.CollectionMonth>({
    analysis: "receivables",
    title: "月別の入金と回収",
    columns: () => [
      ["月", monthOf],
      ["入金(件)", (row) => count(row.payments), "number"],
      ["入金額(円)", (row) => yen(row.received), "yen"],
      ["振込手数料(円)", (row) => yen(row.fee), "yen"],
      ...collectionColumns<queries.CollectionMonth>(),
    ],
    load: (range) => queries.collectionsByMonth(range),
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      payments: countOf(rows, (row) => row.payments),
      received: totalOf(rows, (row) => row.received),
      fee: totalOf(rows, (row) => row.fee),
      ...queries.addCollections(rows),
    }),
    screen: { hidden: ["振込手数料(円)", "期限内の回収率(%)"] },
  }),
  "collections-by-customer": table<queries.CollectionCustomer>({
    analysis: "receivables",
    title: "得意先別の回収(期間内に支払期限を迎えた請求)",
    columns: () => [
      ["得意先コード", (row) => row.code],
      ["得意先", (row) => row.name],
      ...collectionColumns<queries.CollectionCustomer>(),
    ],
    load: (range) => queries.collectionsByCustomer(range),
    rowKey: (row) => row.id,
    total: (rows) => ({ id: "", code: "合計", name: "", ...queries.addCollections(rows) }),
    screen: { hidden: ["うち期限内(円)"] },
    link: {
      label: "得意先",
      permission: "invoices.view",
      href: (row) => `/invoices/receivables/${row.id}`,
    },
  }),
  payments: table<queries.PaymentLine>({
    analysis: "receivables",
    title: "入金の明細",
    columns: () => [
      ["入金番号", (row) => row.number],
      ["入金日", (row) => formatDate(row.receivedOn)],
      ["得意先コード", (row) => row.customer.code],
      ["得意先", (row) => row.customer.name],
      ["入金方法", (row) => PAYMENT_METHOD_LABELS[row.method]],
      ["入金額(円)", (row) => row.amount.toString(), "yen"],
      ["振込手数料(円)", (row) => row.feeAmount.toString(), "yen"],
      ["請求へ充てた額(円)", (row) => row.allocatedAmount.toString(), "yen"],
    ],
    load: queries.paymentsIn,
    rowKey: (row) => row.id,
    sums: ["入金額(円)", "振込手数料(円)", "請求へ充てた額(円)"],
    screen: { limit: 50 },
    link: { label: "入金番号", permission: "payments.view", href: (row) => `/payments/${row.id}` },
  }),
};

function lateDaysOf(dueDate: string): number {
  return Math.max(0, Math.round((Date.parse(businessToday()) - Date.parse(dueDate)) / 86_400_000));
}
