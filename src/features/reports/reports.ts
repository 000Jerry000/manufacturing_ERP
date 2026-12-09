import "server-only";
import { canViewAllStockCost, canViewLaborCost, canViewMaterialCost } from "@/features/items/access";
import {
  amountOf,
  costCompositionChart,
  efficiencyChart,
  employeeEfficiencyChart,
  grossMarginChart,
  materialRanking,
  materialUsageChart,
  pointOf,
  rankingChart,
  salesRanking,
  turnoverChart,
  yearOverYearChart,
} from "@/features/reports/chart-data";
import { ANALYSES, type Permissions, countOf, totalOf } from "@/features/reports/definition";
import { monthTick, percentText, yen } from "@/features/reports/display";
import { totalAttendance } from "@/features/reports/operations";
import type { MonthRange } from "@/features/reports/period";
import { AGING_BUCKETS, backlogByDueMonth, defectRateOf, percentOf } from "@/features/reports/queries";
import type { ReportChart } from "@/features/reports/report-charts";
import { turnoverOfPeriod } from "@/features/reports/supply-queries";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import { addCollections, comparableTotal, growthOf } from "@/features/reports/trade-queries";
import { conversionTotal } from "@/features/reports/trade-tables";
import { addTotals, efficiencyOf, hoursOf, hoursText, productivityOf } from "@/features/work-logs/summary";
import { businessToday, formatCount, formatDecimal } from "@/lib/format";
import { type Decimal, sum, toDecimal } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { monthLabel } from "@/lib/work-calendar";

/**
 * 帳票の定義。画面、Excel、PDF で、同じ数字と表を使う。
 * 表は REPORT_TABLES で定義し、ここでは、どの表を並べ、どの数字とグラフを先に見せるかを決める。
 */

export const REPORT_GROUPS = {
  sales: "販売",
  production: "生産",
  stock: "在庫",
  purchasing: "購買",
  costs: "労務・原価",
  quality: "品質・勤怠",
  finance: "請求・入金",
} as const;

export type ReportStat = { label: string; value: string; note?: string; alert?: boolean };

type RowsOf<Key extends ReportTableKey> = Awaited<ReturnType<(typeof REPORT_TABLES)[Key]["load"]>>;
type Loaded<Key extends ReportTableKey> = { [Table in Key]: RowsOf<Table> };

type Definition<Key extends ReportTableKey> = {
  title: string;
  group: keyof typeof REPORT_GROUPS;
  description: string;
  /** 期間を選ばず、現在の状態だけを示す帳票 */
  isCurrent?: boolean;
  /** 期間の代わりに基準の月を選び、その月末(今月なら今日)の残高を示す帳票 */
  asOf?: boolean;
  allowed: (permissions: Permissions) => boolean;
  tables: readonly Key[];
  summarize: (rows: Loaded<Key>, permissions: Permissions) => { stats: (ReportStat | false)[]; charts: (ReportChart | false)[] };
};

export type ReportDefinition = Definition<ReportTableKey>;

/** 表の種類は定義ごとに異なるため、読み込んだあとの処理では共通の型で扱う */
const report = <const Key extends ReportTableKey>(definition: Definition<Key>) =>
  definition as unknown as ReportDefinition;

const anyOf =
  (...names: Permission[]) =>
  (permissions: Permissions) =>
    names.some((name) => permissions.has(name));

const signed = (text: string) => (text && Number(text) > 0 ? `+${text}` : text);
const countText = (value: number, unit = "件") => `${formatCount(value)}${unit}`;

export const REPORTS = {
  "monthly-sales": report({
    title: "月次売上報告書",
    group: "sales",
    description: "月ごとの売上高と粗利を、前年の同じ月と比べます。金額は税抜です。",
    allowed: ANALYSES.sales.allowed,
    tables: ["sales-by-month", "sales-year-over-year"],
    summarize: ({ "sales-by-month": months, "sales-year-over-year": years }, permissions) => {
      const showCost = permissions.has("costs.view");
      const amount = totalOf(months, (row) => row.amount);
      const profit = amount.sub(totalOf(months, (row) => row.cost));
      const comparable = comparableTotal(years);
      const best = months.toSorted((a, b) => b.amount.comparedTo(a.amount))[0];
      return {
        stats: [
          { label: "売上高", value: yen(amount), note: `うち返品・値引 ${yen(totalOf(months, (row) => row.adjustments))}` },
          {
            label: "前年同期からの増減",
            value: percentText(signed(growthOf(comparable))),
            note: comparable.previousAmount.gt(0)
              ? `導入前を含み今月を除く ${yen(comparable.amount)}、前年 ${yen(comparable.previousAmount)}`
              : "比べられる前年の売上がありません",
          },
          showCost && { label: "粗利", value: yen(profit), note: `粗利率 ${percentText(percentOf(profit, amount))}` },
          !!best && best.amount.gt(0) && { label: "売上高が最も多い月", value: yen(best.amount), note: monthLabel(best.month) },
        ],
        charts: [yearOverYearChart(years), showCost && grossMarginChart(months)],
      };
    },
  }),
  "customer-sales": report({
    title: "得意先別売上報告書",
    group: "sales",
    description: "得意先ごとの売上高と構成比です。返品と値引を差し引いています。金額は税抜です。",
    allowed: ANALYSES.sales.allowed,
    tables: ["sales-by-customer"],
    summarize: ({ "sales-by-customer": customers }) => {
      const total = totalOf(customers, (row) => row.amount);
      const top = totalOf(customers.slice(0, 3), (row) => row.amount);
      return {
        stats: [
          { label: "売上高", value: yen(total) },
          { label: "売上のあった得意先", value: countText(customers.length, "社") },
          { label: "上位3社の割合", value: percentText(percentOf(top, total)), note: "特定の得意先への偏りの目安" },
        ],
        charts: [salesRanking(customers, "得意先")],
      };
    },
  }),
  "product-sales": report({
    title: "製品別売上報告書",
    group: "sales",
    description: "製品と、製品の区分ごとの販売数と売上高です。金額は税抜です。",
    allowed: ANALYSES.sales.allowed,
    tables: ["sales-by-product", "sales-by-category"],
    summarize: ({ "sales-by-product": products, "sales-by-category": categories }) => {
      const total = totalOf(products, (row) => row.amount);
      return {
        stats: [
          { label: "売上高", value: yen(total) },
          { label: "売れた製品", value: countText(products.filter((row) => row.id).length, "品目") },
          { label: "上位5品目の割合", value: percentText(percentOf(totalOf(products.slice(0, 5), (row) => row.amount), total)) },
        ],
        charts: [
          salesRanking(products, "製品"),
          rankingChart(categories.filter((row) => row.id && row.amount.gt(0)), (row) => amountOf(row.amount), {
            title: "製品の区分別の売上高",
            unit: "円",
            label: "売上高",
          }),
        ],
      };
    },
  }),
  "quotation-conversion": report({
    title: "見積受注率報告書",
    group: "sales",
    description: "期間内に提出した見積が、受注につながった割合です。受注率は、受注した件数 ÷ 提出した件数です。",
    allowed: anyOf("reports.view", "quotations.view"),
    tables: ["quotations-by-month", "quotations-by-customer", "quotations-by-rep", "lost-quotations"],
    summarize: ({ "quotations-by-month": months, "quotations-by-rep": reps }) => {
      const total = conversionTotal(months);
      const waiting = total.submitted - total.ordered - total.lost;
      return {
        stats: [
          { label: "提出した見積", value: countText(total.submitted), note: yen(total.submittedAmount) },
          { label: "受注した見積", value: countText(total.ordered), note: yen(total.orderedAmount) },
          {
            label: "受注率",
            value: percentText(percentOf(total.ordered, total.submitted)),
            note: `結果が出た見積だけでは ${percentText(percentOf(total.ordered, total.ordered + total.lost))}`,
          },
          { label: "返事待ち", value: countText(waiting), note: `失注 ${countText(total.lost)}` },
        ],
        charts: [
          {
            type: "columns",
            stacked: true,
            title: "提出した見積の結果",
            description: "見積を提出した月ごとの件数",
            unit: "件",
            series: [
              { key: "ordered", label: "受注" },
              { key: "lost", label: "失注" },
              { key: "waiting", label: "返事待ち" },
            ],
            data: months.map((row) => ({
              label: monthTick(row.month),
              ordered: row.ordered,
              lost: row.lost,
              waiting: row.submitted - row.ordered - row.lost,
            })),
          },
          rankingChart(reps, (row) => Number(percentOf(row.ordered, row.submitted) || 0), {
            title: "営業担当別の受注率",
            description: "提出額の大きい順",
            unit: "%",
            label: "受注率",
          }),
        ],
      };
    },
  }),
  "order-backlog": report({
    title: "受注残報告書",
    group: "sales",
    description: "確定した受注のうち、まだ出荷していない分です。金額は税抜です。",
    isCurrent: true,
    allowed: (permissions) =>
      permissions.has("reports.view") ||
      (permissions.has("salesOrders.view") && anyOf("quotations.view", "sales.view")(permissions)),
    tables: ["backlog-by-customer", "backlog-lines"],
    summarize: ({ "backlog-by-customer": customers, "backlog-lines": lines }) => {
      const today = businessToday();
      const late = lines.filter((line) => line.dueDate < today);
      const orders = (rows: typeof lines) => new Set(rows.map((line) => line.orderId)).size;
      const month = lines.filter((line) => line.dueDate.startsWith(today.slice(0, 7)) && line.dueDate >= today);
      return {
        stats: [
          { label: "受注残高", value: yen(totalOf(lines, (line) => line.amount)), note: `${countText(orders(lines))}の受注、${customers.length}社` },
          {
            label: "うち納期遅れ",
            value: yen(totalOf(late, (line) => line.amount)),
            note: `${countText(orders(late))}の受注`,
            alert: late.length > 0,
          },
          { label: "今月中に納期が来る分", value: yen(totalOf(month, (line) => line.amount)), note: `${countText(orders(month))}の受注` },
        ],
        charts: [
          {
            type: "columns",
            title: "納期の月ごとの受注残",
            unit: "円",
            series: [{ key: "amount", label: "受注残高" }],
            data: backlogByDueMonth(lines).map((row) => ({ label: row.label, amount: amountOf(row.amount) })),
          },
          rankingChart(customers, (row) => amountOf(row.amount), { title: "得意先別の受注残", unit: "円", label: "受注残高" }),
        ],
      };
    },
  }),
  "production-performance": report({
    title: "生産実績報告書",
    group: "production",
    description: "完成した製造指示の納期、能率、工程の稼働、不良をまとめます。",
    allowed: anyOf("reports.view", "productionOrders.view"),
    tables: ["production-by-month", "efficiency-by-month", "production-by-process", "production-by-product"],
    summarize: ({ "production-by-month": months, "efficiency-by-month": work }) => {
      const completed = countOf(months, (row) => row.completed);
      const onTime = countOf(months, (row) => row.onTime);
      const defects = totalOf(months, (row) => row.defects);
      const processed = totalOf(months, (row) => row.processed);
      const effort = { standard: totalOf(work, (row) => row.standard), minutes: countOf(work, (row) => row.minutes) };
      return {
        stats: [
          { label: "完成した製造指示", value: countText(completed) },
          { label: "納期遵守率", value: percentText(percentOf(onTime, completed)), note: `必要日までに完成 ${countText(onTime)}` },
          {
            label: "能率",
            value: percentText(efficiencyOf(effort)),
            note: `標準時間 ${hoursText(effort.standard)} ÷ 作業時間 ${hoursText(effort.minutes)}`,
          },
          {
            label: "不良率",
            value: percentText(defectRateOf(defects, processed)),
            note: `不良 ${formatDecimal(defects)} / 延べ加工数 ${formatDecimal(processed)}`,
          },
        ],
        charts: [onTimeChart(months), efficiencyChart(work)],
      };
    },
  }),
  "production-delays": report({
    title: "生産遅延報告書",
    group: "production",
    description: "いま遅れている製造と、期間内に必要日より遅れて完成した製造です。",
    allowed: anyOf("reports.view", "productionOrders.view"),
    tables: ["current-delays", "late-completions", "production-by-month"],
    summarize: ({ "current-delays": delays, "late-completions": late, "production-by-month": months }) => {
      const overdue = delays.filter((row) => row.delay.level === "LATE").length;
      const completed = countOf(months, (row) => row.completed);
      return {
        stats: [
          { label: "必要日を過ぎた製造(現在)", value: countText(overdue), alert: overdue > 0 },
          { label: "間に合わない見込み(現在)", value: countText(delays.length - overdue) },
          {
            label: "遅れて完成した製造",
            value: countText(late.length),
            note: `完成した製造 ${countText(completed)}の ${percentText(percentOf(late.length, completed))}`,
          },
          {
            label: "遅れの平均",
            value: late.length === 0 ? "–" : `${averageOf(countOf(late, (row) => row.days), late.length)}日`,
            note: late.length === 0 ? "遅れて完成した製造はありません" : `最大 ${Math.max(...late.map((row) => row.days))}日`,
          },
        ],
        charts: [onTimeChart(months)],
      };
    },
  }),
  "material-consumption": report({
    title: "材料使用報告書",
    group: "stock",
    description: "製造で使った材料の数量と金額です。出庫した分から、戻した分を引いています。",
    allowed: anyOf("reports.view", "inventory.view"),
    tables: ["material-usage-by-month", "material-usage-by-item"],
    summarize: ({ "material-usage-by-month": months, "material-usage-by-item": items }, permissions) => {
      const showCost = canViewMaterialCost(permissions);
      const used = totalOf(months, (row) => row.used);
      const active = months.filter((row) => row.items > 0).length;
      return {
        stats: [
          { label: "使った材料", value: countText(items.length, "品目") },
          showCost && { label: "使用額", value: yen(used), note: active > 0 ? `1か月の平均 ${yen(used.div(active))}` : undefined },
          showCost && {
            label: "材料の仕入高",
            value: yen(totalOf(months, (row) => row.received)),
            note: "使用額より多い分は、在庫に残っています",
          },
        ],
        charts: showCost ? [materialUsageChart(months), materialRanking(items)] : [],
      };
    },
  }),
  "inventory-valuation": report({
    title: "在庫評価報告書",
    group: "stock",
    description: "期間の最後の月末(今月なら今日)の在庫を、移動平均の単価で評価した金額です。月ごとの在庫金額と回転率も示します。",
    allowed: (permissions) => anyOf("reports.view", "inventory.view")(permissions) && canViewAllStockCost(permissions),
    tables: ["stock-by-category", "stock-turnover", "stock-valuation"],
    summarize: ({ "stock-by-category": categories, "stock-turnover": months, "stock-valuation": items }) => {
      const valueOfType = (type?: "MATERIAL" | "PRODUCT") =>
        totalOf(items.filter((row) => !type || row.type === type), (row) => row.value);
      const turnover = (side: "material" | "product") => {
        const value = turnoverOfPeriod(months.map((row) => row[side]));
        return value ? `${value}回` : "–";
      };
      return {
        stats: [
          { label: "在庫金額(期間の末日)", value: yen(valueOfType()), note: countText(items.length, "品目") },
          { label: "うち材料", value: yen(valueOfType("MATERIAL")), note: `期間中の回転率 ${turnover("material")}` },
          { label: "うち製品", value: yen(valueOfType("PRODUCT")), note: `期間中の回転率 ${turnover("product")}` },
        ],
        charts: [
          {
            type: "columns",
            stacked: true,
            title: "在庫金額の推移",
            description: "各月末の金額。今月は現在の金額",
            unit: "円",
            series: [
              { key: "material", label: "材料" },
              { key: "product", label: "製品" },
            ],
            data: months.map((row) => ({
              label: monthTick(row.month),
              material: amountOf(row.material.closing),
              product: amountOf(row.product.closing),
            })),
          },
          turnoverChart(months),
          rankingChart(categories, (row) => amountOf(row.value), {
            title: "区分別の在庫金額(期間の末日)",
            unit: "円",
            label: "在庫金額",
          }),
        ],
      };
    },
  }),
  "low-stock": report({
    title: "在庫不足報告書",
    group: "stock",
    description: "これからの入庫と出庫の予定を反映しても、安全在庫や発注点を下回る品目と、手配の提案です。",
    isCurrent: true,
    allowed: anyOf("reports.view", "inventory.view"),
    tables: ["low-stock", "reorder-suggestions"],
    summarize: ({ "low-stock": items, "reorder-suggestions": suggestions }, permissions) => {
      const short = items.filter((row) => row.shortage.gt(0));
      const stockout = suggestions.filter((row) => row.stockoutOn);
      return {
        stats: [
          { label: "安全在庫を下回る品目", value: countText(short.length, "品目"), alert: short.length > 0 },
          { label: "発注点を下回る材料", value: countText(items.length - short.length, "品目"), note: "安全在庫は、まだ保てます" },
          { label: "欠品が見込まれる材料", value: countText(stockout.length, "品目"), alert: stockout.length > 0 },
          canViewMaterialCost(permissions) && {
            label: "提案どおりに手配した金額",
            value: yen(totalOf(suggestions, (row) => row.amount)),
            note: `${countText(suggestions.length, "品目")}、標準仕入単価による見込み`,
          },
        ],
        charts: [],
      };
    },
  }),
  purchasing: report({
    title: "購買報告書",
    group: "purchasing",
    description: "入荷した金額から返品した金額を引いた仕入高と、まだ入荷していない発注です。金額は税抜です。",
    allowed: (permissions) =>
      anyOf("reports.view", "purchaseOrders.view")(permissions) && canViewMaterialCost(permissions),
    tables: ["purchases-by-month", "purchases-by-supplier", "purchases-by-item", "open-purchase-lines"],
    summarize: ({
      "purchases-by-month": months,
      "purchases-by-supplier": suppliers,
      "open-purchase-lines": lines,
    }) => {
      const late = lines.filter((line) => line.lateDays > 0);
      return {
        stats: [
          { label: "仕入高", value: yen(totalOf(months, (row) => row.amount)), note: `入荷 ${countText(countOf(months, (row) => row.count))}` },
          { label: "仕入のあった仕入先", value: countText(suppliers.length, "社") },
          { label: "発注残高(現在)", value: yen(totalOf(lines, (line) => line.amount)), note: `明細 ${countText(lines.length)}` },
          { label: "納期を過ぎた発注残(現在)", value: countText(late.length), alert: late.length > 0 },
        ],
        charts: [
          {
            type: "columns",
            title: "月別の仕入高",
            unit: "円",
            series: [{ key: "amount", label: "仕入高" }],
            data: months.map((row) => ({ label: monthTick(row.month), amount: amountOf(row.amount) })),
          },
          rankingChart(suppliers.filter((row) => row.amount.gt(0)), (row) => amountOf(row.amount), {
            title: "仕入先別の仕入高",
            unit: "円",
            label: "仕入高",
          }),
        ],
      };
    },
  }),
  "supplier-performance": report({
    title: "仕入先評価報告書",
    group: "purchasing",
    description: "期間内に入荷した明細の、納期と品質による評価です。評価の基準は、業務の設定で決めています。",
    allowed: anyOf("reports.view", "purchaseOrders.view"),
    tables: ["supplier-performance"],
    summarize: ({ "supplier-performance": suppliers }) => {
      const lines = countOf(suppliers, (row) => row.lines);
      const delivered = totalOf(suppliers, (row) => row.delivered);
      const overdue = countOf(suppliers, (row) => row.overdue);
      const measured = suppliers.filter((row) => row.onTimeRate);
      return {
        stats: [
          { label: "評価した仕入先", value: countText(measured.length, "社"), note: ratingText(measured) },
          { label: "納期遵守率", value: percentText(percentOf(countOf(suppliers, (row) => row.onTime), lines)), note: `入荷した明細 ${countText(lines)}` },
          { label: "不良率", value: percentText(defectRateOf(totalOf(suppliers, (row) => row.defective), delivered)), note: "納品された金額に占める割合" },
          { label: "納期を過ぎた発注残(現在)", value: countText(overdue), alert: overdue > 0 },
        ],
        charts: [
          rankingChart(
            measured.toSorted((a, b) => b.onTimeRate!.comparedTo(a.onTimeRate!)),
            (row) => row.onTimeRate!.toDecimalPlaces(1).toNumber(),
            { title: "納期遵守率の高い仕入先", unit: "%", label: "納期遵守率" },
          ),
          rankingChart(
            measured
              .filter((row) => row.defectRate?.gt(0))
              .toSorted((a, b) => b.defectRate!.comparedTo(a.defectRate!)),
            (row) => row.defectRate!.toDecimalPlaces(2).toNumber(),
            { title: "不良率の高い仕入先", description: "不良がなかった仕入先は表示しません", unit: "%", label: "不良率" },
          ),
        ],
      };
    },
  }),
  "work-time": report({
    title: "作業時間報告書",
    group: "costs",
    description: "作業実績による、部署、社員、工程ごとの作業時間と能率です。",
    allowed: anyOf("workLogs.view", "costs.view"),
    tables: ["labor-by-month", "labor-by-department", "labor-by-employee", "labor-by-process"],
    summarize: ({ "labor-by-month": months, "labor-by-employee": employees }, permissions) => {
      const total = addTotals(months);
      return {
        stats: [
          { label: "作業時間", value: hoursText(total.minutes), note: `うち時間外 ${hoursText(total.overtime)}` },
          { label: "能率", value: percentText(efficiencyOf(total)), note: `標準時間 ${hoursText(total.standard)} ÷ 作業時間` },
          { label: "1時間あたりの良品数", value: productivityOf(total) || "–", note: `良品 ${formatDecimal(total.good)}` },
          canViewLaborCost(permissions)
            ? { label: "労務費", value: yen(total.labor) }
            : { label: "手直しの時間", value: hoursText(total.rework) },
        ],
        charts: [
          {
            type: "columns",
            stacked: true,
            title: "月別の作業時間",
            description: "所定の勤務時間の内と外",
            unit: "時間",
            series: [
              { key: "regular", label: "所定の時間内" },
              { key: "overtime", label: "時間外" },
            ],
            data: months.map((row) => ({
              label: monthTick(row.month),
              regular: Number(hoursOf(row.minutes - row.overtime)),
              overtime: Number(hoursOf(row.overtime)),
            })),
          },
          employeeEfficiencyChart(employees),
        ],
      };
    },
  }),
  "labor-cost": report({
    title: "労務費報告書",
    group: "costs",
    description: "作業実績の時間に、作業した日の時間単価を掛けた労務費です。",
    allowed: anyOf("costs.view"),
    tables: ["labor-cost-by-month", "labor-cost-by-department", "labor-cost-by-employee", "labor-cost-by-product", "labor-cost-by-order"],
    summarize: ({ "labor-cost-by-month": months, "labor-cost-by-department": departments, "labor-cost-by-product": products }) => {
      const labor = totalOf(months, (row) => row.labor);
      const minutes = countOf(months, (row) => row.minutes);
      const overtime = countOf(months, (row) => row.overtime);
      return {
        stats: [
          { label: "労務費", value: yen(labor), note: `作業時間 ${hoursText(minutes)}` },
          { label: "1時間あたりの労務費", value: minutes > 0 ? yen(labor.mul(60).div(minutes)) : "–" },
          { label: "時間外の割合", value: percentText(percentOf(overtime, minutes)), note: hoursText(overtime) },
          { label: "売上高に対する割合", value: percentText(percentOf(labor, totalOf(months, (row) => row.sales))) },
        ],
        charts: [
          {
            type: "columns",
            title: "月別の労務費",
            unit: "円",
            series: [{ key: "labor", label: "労務費" }],
            data: months.map((row) => ({ label: monthTick(row.month), labor: amountOf(row.labor) })),
          },
          rankingChart(departments.length > 1 ? departments : products, (row) => amountOf(row.labor), {
            title: departments.length > 1 ? "部署別の労務費" : "製品別の労務費",
            unit: "円",
            label: "労務費",
          }),
        ],
      };
    },
  }),
  "manufacturing-cost": report({
    title: "製造原価報告書",
    group: "costs",
    description: "期間内に完成した製造の、見込みと実際の原価です。実際原価は、完成のときに確定した金額です。",
    allowed: anyOf("costs.view"),
    tables: ["costs-by-month", "costs-by-element", "costs-by-product", "costs-by-order"],
    summarize: ({ "costs-by-month": months, "costs-by-element": elements }) => {
      const [planned, actual] = [totalOf(months, (row) => row.planned), totalOf(months, (row) => row.actual)];
      const variance = actual.sub(planned);
      const material = elements.find((row) => row.key === "material");
      return {
        stats: [
          { label: "実際原価", value: yen(actual), note: `完成した製造 ${countText(countOf(months, (row) => row.orders))}` },
          { label: "見込み原価", value: yen(planned) },
          {
            label: "見込みとの差異",
            value: signedYen(variance),
            note: `見込みに対して ${percentText(signed(percentOf(variance, planned)))}`,
            alert: variance.gt(0),
          },
          { label: "材料費の割合", value: percentText(material?.share ?? ""), note: material && yen(material.actual) },
        ],
        charts: [costCompositionChart(months), plannedCostChart(months)],
      };
    },
  }),
  profitability: report({
    title: "収益性報告書",
    group: "costs",
    description: "得意先、製品、製造指示ごとの粗利です。得意先と製品は計上した売上、製造指示は完成した数量で計算します。",
    allowed: anyOf("costs.view"),
    tables: ["sales-by-month", "profit-by-customer", "profit-by-product", "profit-by-order"],
    summarize: ({ "sales-by-month": months, "profit-by-customer": customers, "profit-by-product": products, "profit-by-order": orders }) => {
      const amount = totalOf(months, (row) => row.amount);
      const profit = amount.sub(totalOf(months, (row) => row.cost));
      const losing = orders.filter((row) => row.profit!.isNegative());
      const profitOf = (row: { amount: Decimal; cost: Decimal }) => amountOf(row.amount.sub(row.cost));
      return {
        stats: [
          { label: "売上高", value: yen(amount) },
          { label: "粗利", value: yen(profit) },
          { label: "粗利率", value: percentText(percentOf(profit, amount)) },
          {
            label: "赤字の製造",
            value: countText(losing.length),
            note: losing.length > 0 ? yen(sum(losing.map((row) => row.profit!))) : `粗利を求めた製造 ${countText(orders.length)}`,
            alert: losing.length > 0,
          },
        ],
        charts: [
          grossMarginChart(months),
          {
            type: "columns",
            title: "売上高と粗利の推移",
            unit: "円",
            series: [
              { key: "amount", label: "売上高" },
              { key: "profit", label: "粗利" },
            ],
            data: months.map((row) => ({ label: monthTick(row.month), amount: amountOf(row.amount), profit: profitOf(row) })),
          },
          rankingChart(customers.filter((row) => row.id), profitOf, { title: "得意先別の粗利", unit: "円", label: "粗利" }),
          rankingChart(products.filter((row) => row.id), profitOf, { title: "製品別の粗利", unit: "円", label: "粗利" }),
        ],
      };
    },
  }),
  "quality-defects": report({
    title: "品質不良報告書",
    group: "quality",
    description: "承認した検査の結果、不良の分類、不適合の報告をまとめます。",
    allowed: ANALYSES.quality.allowed,
    tables: ["quality-by-month", "quality-by-category", "quality-by-item", "defect-reports"],
    summarize: ({ "quality-by-month": months, "quality-by-category": categories, "defect-reports": reports }) => {
      const lots = countOf(months, (row) => row.lots);
      const defects = totalOf(months, (row) => row.defects);
      const quantity = totalOf(months, (row) => row.quantity);
      const open = reports.filter((row) => row.status !== "CLOSED").length;
      return {
        stats: [
          { label: "検査", value: countText(lots), note: `不合格 ${countText(countOf(months, (row) => row.failed))}` },
          { label: "不良率", value: percentText(defectRateOf(defects, quantity)), note: `不合格数 ${formatDecimal(defects)} / 検査数 ${formatDecimal(quantity)}` },
          { label: "不適合の報告", value: countText(reports.length) },
          { label: "うち対応中", value: countText(open), alert: open > 0 },
        ],
        charts: [
          {
            type: "level",
            title: "不良率の推移",
            description: "検査した数に占める、不合格の数の割合",
            unit: "%",
            series: [{ key: "rate", label: "不良率" }],
            data: months.map((row) => ({ label: monthTick(row.month), rate: pointOf(defectRateOf(row.defects, row.quantity)) })),
          },
          rankingChart(categories, (row) => row.total.toNumber(), {
            title: "不良の分類",
            description: "作業中と検査で見つけた不良の数",
            unit: "個",
            label: "不良数",
          }),
        ],
      };
    },
  }),
  attendance: report({
    title: "勤怠報告書",
    group: "quality",
    description: "出勤、残業、休暇、遅刻と早退です。承認した月は承認したときの集計を、それ以外の月は現在の記録を使います。",
    allowed: ANALYSES.attendance.allowed,
    tables: ["attendance-by-month", "attendance-by-department", "attendance-by-employee"],
    summarize: ({ "attendance-by-month": months, "attendance-by-employee": employees }) => {
      const total = totalAttendance(months);
      return {
        stats: [
          { label: "勤務時間", value: hoursText(total.workedMinutes), note: `出勤 延べ${formatCount(total.workDays)}日` },
          { label: "残業", value: hoursText(total.overtimeMinutes), note: `休日勤務 ${hoursText(total.holidayMinutes)}` },
          { label: "残業の上限を超えた月", value: `延べ${countText(total.overLimit, "名")}`, alert: total.overLimit > 0 },
          { label: "休暇と欠勤", value: `${formatDecimal(toDecimal(total.leaveDays))}日`, note: `欠勤 ${formatDecimal(toDecimal(total.absenceDays))}日` },
        ],
        charts: [
          {
            type: "columns",
            title: "月別の残業時間",
            description: "全員の合計",
            unit: "時間",
            series: [{ key: "overtime", label: "残業" }],
            data: months.map((row) => ({ label: monthTick(row.month), overtime: Number(hoursOf(row.overtimeMinutes)) })),
          },
          rankingChart(employees.filter((row) => row.overtimeMinutes > 0), (row) => Number(hoursOf(row.overtimeMinutes)), {
            title: "残業の多い社員",
            description: "期間中の合計",
            unit: "時間",
            label: "残業",
          }),
        ],
      };
    },
  }),
  "accounts-receivable": report({
    title: "売掛金報告書",
    group: "finance",
    description: "基準日に入金が残っていた請求を、支払期限からの日数で分けます。過去の月末の残高も確かめられます。金額は税込です。",
    asOf: true,
    allowed: anyOf("reports.view", "invoices.view"),
    tables: ["receivable-aging", "open-invoices"],
    summarize: ({ "receivable-aging": customers, "open-invoices": invoices }) => {
      const buckets = AGING_BUCKETS.map((label, index) => ({ label, amount: totalOf(customers, (row) => row.buckets[index]!) }));
      const overdue = totalOf(buckets.slice(1), (row) => row.amount);
      const total = totalOf(customers, (row) => row.total);
      const oldest = Math.max(0, ...invoices.map((row) => row.lateDays));
      return {
        stats: [
          { label: "未回収の請求", value: yen(total), note: `${countText(invoices.length)}、${customers.length}社` },
          { label: "うち期限を過ぎた金額", value: yen(overdue), note: `未回収の ${percentText(percentOf(overdue, total))}`, alert: overdue.gt(0) },
          { label: "最も長い遅れ", value: `${formatCount(oldest)}日`, alert: oldest > 30 },
        ],
        charts: [
          {
            type: "columns",
            title: "支払期限からの日数",
            description: "未回収の請求の金額",
            unit: "円",
            series: [{ key: "amount", label: "未回収額" }],
            data: buckets.map((row) => ({ label: row.label, amount: amountOf(row.amount) })),
          },
          rankingChart(customers, (row) => amountOf(row.total), { title: "得意先別の未回収額", unit: "円", label: "未回収額" }),
        ],
      };
    },
  }),
  "payment-collection": report({
    title: "入金回収報告書",
    group: "finance",
    description: "期間内の入金と、支払期限を迎えた請求の回収の状況です。回収率は、回収額 ÷ 請求額です。金額は税込です。",
    allowed: anyOf("reports.view", "payments.view"),
    tables: ["collections-by-month", "collections-by-customer", "payments"],
    summarize: ({ "collections-by-month": months }) => {
      const total = addCollections(months);
      const rest = total.billed.sub(total.collected);
      return {
        stats: [
          { label: "入金額", value: yen(totalOf(months, (row) => row.received)), note: countText(countOf(months, (row) => row.payments)) },
          { label: "回収率", value: percentText(percentOf(total.collected, total.billed)), note: `期限を迎えた請求 ${yen(total.billed)}` },
          { label: "期限内の回収率", value: percentText(percentOf(total.onTime, total.billed)) },
          { label: "期限を過ぎた未回収", value: yen(rest), alert: rest.gt(0) },
        ],
        charts: [
          {
            type: "columns",
            title: "月別の入金額",
            unit: "円",
            series: [{ key: "received", label: "入金額" }],
            data: months.map((row) => ({ label: monthTick(row.month), received: amountOf(row.received) })),
          },
          {
            type: "level",
            title: "回収率の推移",
            description: "支払期限の月ごとの、請求額に対する割合",
            unit: "%",
            series: [
              { key: "collected", label: "回収率" },
              { key: "onTime", label: "期限内の回収率" },
            ],
            data: months.map((row) => ({
              label: monthTick(row.month),
              collected: pointOf(percentOf(row.collected, row.billed)),
              onTime: pointOf(percentOf(row.onTime, row.billed)),
            })),
          },
        ],
      };
    },
  }),
} satisfies Record<string, ReportDefinition>;

export type ReportSlug = keyof typeof REPORTS;

export const isReportSlug = (value: string): value is ReportSlug => Object.hasOwn(REPORTS, value);

export const allowedReports = (permissions: Permissions) =>
  (Object.keys(REPORTS) as ReportSlug[]).filter((slug) => REPORTS[slug].allowed(permissions));

/** 表は、分析の画面か、その表を含む帳票のどちらかを使える人が出力できる */
export const canExportTable = (key: ReportTableKey, permissions: Permissions) =>
  ANALYSES[REPORT_TABLES[key].analysis].allowed(permissions) ||
  allowedReports(permissions).some((slug) => REPORTS[slug].tables.includes(key));

export type LoadedReport = {
  rows: Record<ReportTableKey, unknown[]>;
  stats: ReportStat[];
  charts: ReportChart[];
};

/** 帳票に載せる表を読み込み、主な数字とグラフを作る。呼び出し側で allowed を確認してから使うこと */
export async function loadReport(slug: ReportSlug, range: MonthRange, permissions: Permissions): Promise<LoadedReport> {
  const definition: ReportDefinition = REPORTS[slug];
  const entries = await Promise.all(
    definition.tables.map(async (key) => [key, await REPORT_TABLES[key].load(range)] as const),
  );
  const rows = Object.fromEntries(entries) as Loaded<ReportTableKey>;
  const { stats, charts } = definition.summarize(rows, permissions);
  return { rows, stats: stats.filter((stat) => !!stat), charts: charts.filter((chart) => !!chart) };
}

// ---- 共通の部品 --------------------------------------------

function signedYen(value: Decimal): string {
  return `${value.gt(0) ? "+" : ""}${yen(value)}`;
}

function averageOf(total: number, whole: number): string {
  return toDecimal(total).div(whole).toDecimalPlaces(1).toString();
}

function ratingText(rows: { rating: string | null }[]): string {
  return ["A", "B", "C"].map((rating) => `${rating} ${rows.filter((row) => row.rating === rating).length}社`).join("、");
}

function onTimeChart(months: { month: string; completed: number; onTime: number }[]): ReportChart {
  return {
    type: "columns",
    stacked: true,
    title: "月別の完成件数",
    description: "必要日までに完成したかどうかの内訳",
    unit: "件",
    series: [
      { key: "onTime", label: "納期内" },
      { key: "late", label: "納期遅れ" },
    ],
    data: months.map((row) => ({ label: monthTick(row.month), onTime: row.onTime, late: row.completed - row.onTime })),
  };
}

function plannedCostChart(months: { month: string; planned: Decimal; actual: Decimal }[]): ReportChart {
  return {
    type: "columns",
    title: "見込みと実際の原価",
    description: "完成した月ごとの合計",
    unit: "円",
    series: [
      { key: "planned", label: "見込み" },
      { key: "actual", label: "実際" },
    ],
    data: months.map((row) => ({ label: monthTick(row.month), planned: amountOf(row.planned), actual: amountOf(row.actual) })),
  };
}
