import "server-only";
import type { CostListRow } from "@/features/costs/queries";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { canViewLaborCost } from "@/features/items/access";
import {
  type Permissions,
  type ReportTableDefinition,
  count,
  countOf,
  hours,
  monthOf,
  table,
  totalOf,
  yen,
} from "@/features/reports/definition";
import * as operations from "@/features/reports/operations";
import { defectRateOf, percentOf } from "@/features/reports/queries";
import {
  type WorkGroup,
  type WorkGroupRow,
  addTotals,
  efficiencyOf,
  groupColumns,
  hoursOf,
  workTotalColumns,
} from "@/features/work-logs/summary";
import type { Column } from "@/lib/audit";
import { businessToday } from "@/lib/format";
import { type Decimal, sum, toDecimal } from "@/lib/money";

/** 労務・原価・勤怠・品質の分析と、経営ダッシュボードの表 */

// ---- 労務 --------------------------------------------------

const laborTable = (
  group: WorkGroup,
  title: string,
  options: Pick<ReportTableDefinition<WorkGroupRow>, "link" | "screen"> = {},
) =>
  table<WorkGroupRow>({
    analysis: "labor",
    title,
    columns: (permissions) => [
      ...groupColumns<WorkGroupRow>(group),
      ...workTotalColumns<WorkGroupRow>(canViewLaborCost(permissions)),
    ],
    load: operations.laborByGroup(group),
    rowKey: (row) => `${row.id}-${row.note}`,
    // 部署の表はコードの列がないため、どちらの列でも「合計」と読めるようにする
    total: (rows) => ({
      id: "",
      code: "合計",
      name: group === "DEPARTMENT" ? "合計" : "",
      note: "",
      group,
      ...addTotals(rows),
    }),
    ...options,
  });

type Planned = { planned: Decimal; actual: Decimal };

const plannedColumns = <Row extends Planned>(): readonly Column<Row>[] => [
  ["予定時間(時間)", (row) => hoursOf(row.planned), "number"],
  ["実績時間(時間)", (row) => hoursOf(row.actual), "number"],
  ["差(時間)", (row) => hoursOf(row.actual.sub(row.planned)), "number"],
  ["予定に対する実績(%)", (row) => percentOf(row.actual, row.planned), "number"],
];

const plannedTotal = (rows: Planned[]) => ({
  planned: totalOf(rows, (row) => row.planned),
  actual: totalOf(rows, (row) => row.actual),
});

// ---- 原価 --------------------------------------------------

type CostTotals = Pick<operations.CostMonth, "orders" | "planned" | "actual" | "elements" | "sales" | "profit" | "hasEstimate">;

const costColumns = <Row extends CostTotals>(): readonly Column<Row>[] => [
  ["見込み原価(円)", (row) => yen(row.planned), "yen"],
  ["材料費(円)", (row) => yen(row.elements.material), "yen"],
  ["労務費(円)", (row) => yen(row.elements.labor), "yen"],
  ["経費(円)", (row) => yen(row.elements.overhead), "yen"],
  ["外注費(円)", (row) => yen(row.elements.outsourcing), "yen"],
  ["実際原価(円)", (row) => yen(row.actual), "yen"],
  ["差異(円)", (row) => yen(row.actual.sub(row.planned)), "yen"],
  ["差異率(%)", (row) => percentOf(row.actual.sub(row.planned), row.planned), "number"],
  ["販売金額(円)", (row) => yen(row.sales), "yen"],
  ["粗利(円)", (row) => yen(row.profit), "yen"],
  ["粗利率(%)", (row) => percentOf(row.profit, row.sales), "number"],
];

const costTotal = (rows: CostTotals[]): CostTotals => ({
  orders: countOf(rows, (row) => row.orders),
  planned: totalOf(rows, (row) => row.planned),
  actual: totalOf(rows, (row) => row.actual),
  elements: {
    material: totalOf(rows, (row) => row.elements.material),
    labor: totalOf(rows, (row) => row.elements.labor),
    overhead: totalOf(rows, (row) => row.elements.overhead),
    outsourcing: totalOf(rows, (row) => row.elements.outsourcing),
  },
  sales: totalOf(rows, (row) => row.sales),
  profit: totalOf(rows, (row) => row.profit),
  hasEstimate: rows.some((row) => row.hasEstimate),
});

// ---- 勤怠 --------------------------------------------------

type AttendanceSummary = Omit<operations.AttendanceMonthRow, "month">;

const attendanceColumns = <Row extends AttendanceSummary>(): readonly Column<Row>[] => [
  ["出勤(日)", (row) => count(row.workDays), "number"],
  ["勤務時間(時間)", (row) => hours(row.workedMinutes), "number"],
  ["残業(時間)", (row) => hours(row.overtimeMinutes), "number"],
  ["休日勤務(時間)", (row) => hours(row.holidayMinutes), "number"],
  ["深夜(時間)", (row) => hours(row.lateNightMinutes), "number"],
  ["遅刻(回)", (row) => count(row.lateCount), "number"],
  ["早退(回)", (row) => count(row.earlyCount), "number"],
  ["休暇(日)", (row) => count(row.leaveDays), "number"],
  ["欠勤(日)", (row) => count(row.absenceDays), "number"],
];

/** 1 人あたりの残業時間 */
const overtimePerPerson = (row: { overtimeMinutes: number; employees: number }) =>
  row.employees === 0 ? "" : hoursOf(toDecimal(row.overtimeMinutes).div(row.employees));

// ---- 品質 --------------------------------------------------

type Lots = Pick<operations.QualityMonth, "lots" | "passed" | "special" | "failed" | "quantity" | "defects">;

const lotColumns = <Row extends Lots>(): readonly Column<Row>[] => [
  ["検査(件)", (row) => count(row.lots), "number"],
  ["合格", (row) => count(row.passed), "number"],
  ["特別採用", (row) => count(row.special), "number"],
  ["不合格", (row) => count(row.failed), "number"],
  ["合格率(%)", (row) => percentOf(row.passed, row.lots), "number"],
  ["検査数", (row) => row.quantity.toString(), "number"],
  ["不合格数", (row) => row.defects.toString(), "number"],
  ["不良率(%)", (row) => defectRateOf(row.defects, row.quantity), "number"],
];

const lotTotal = (rows: Lots[]): Lots => ({
  lots: countOf(rows, (row) => row.lots),
  passed: countOf(rows, (row) => row.passed),
  special: countOf(rows, (row) => row.special),
  failed: countOf(rows, (row) => row.failed),
  quantity: totalOf(rows, (row) => row.quantity),
  defects: totalOf(rows, (row) => row.defects),
});

// ---- 経営ダッシュボード ------------------------------------

/** 原価と粗利は、原価を見られる人だけに表示する */
const managementColumns = (permissions: Permissions): readonly Column<operations.ManagementMonth>[] => {
  const showCost = permissions.has("costs.view");
  const only = (columns: Column<operations.ManagementMonth>[]) => (showCost ? columns : []);
  return [
    ["月", monthOf],
    ["売上高(円)", (row) => yen(row.sales.amount), "yen"],
    ...only([
      ["粗利(円)", (row) => yen(row.sales.amount.sub(row.sales.cost)), "yen"],
      ["粗利率(%)", (row) => percentOf(row.sales.amount.sub(row.sales.cost), row.sales.amount), "number"],
    ]),
    ["受注高(円)", (row) => yen(row.orders.amount), "yen"],
    ["完成(件)", (row) => count(row.production.completed), "number"],
    ["納期遵守率(%)", (row) => percentOf(row.production.onTime, row.production.completed), "number"],
    ...only([
      ["原価差異率(%)", (row) => percentOf(row.costs.actual.sub(row.costs.planned), row.costs.planned), "number"],
    ]),
    ["不良率(%)", (row) => defectRateOf(row.production.defects, row.production.processed), "number"],
    ["不適合(件)", (row) => count(row.quality.reports), "number"],
    ["作業時間(時間)", (row) => hours(row.labor.minutes), "number"],
    ["能率(%)", (row) => efficiencyOf(row.labor), "number"],
    ["残業/人(時間)", (row) => row.averageOvertime?.toString() ?? "", "number"],
  ];
};

export const OPERATION_TABLES = {
  "management-by-month": table<operations.ManagementMonth>({
    analysis: "management",
    title: "月別の主な指標",
    columns: managementColumns,
    load: operations.managementByMonth,
    rowKey: (row) => row.month,
  }),
  "labor-by-month": table<operations.LaborMonth>({
    analysis: "labor",
    title: "月別の作業時間と労務費",
    columns: (permissions) => [
      ["月", monthOf],
      ...workTotalColumns<operations.LaborMonth>(canViewLaborCost(permissions)),
      ["勤務時間(時間)", (row) => hoursOf(row.attendedMinutes), "number"],
      ["直接作業率(%)", (row) => percentOf(row.minutes, row.attendedMinutes), "number"],
    ],
    load: operations.laborByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      bucket: "",
      unit: "MONTH",
      workers: 0,
      attendedMinutes: countOf(rows, (row) => row.attendedMinutes),
      ...addTotals(rows),
    }),
  }),
  "labor-by-department": laborTable("DEPARTMENT", "部署別の作業時間"),
  "labor-by-employee": laborTable("EMPLOYEE", "社員別の作業時間"),
  "labor-by-process": laborTable("PROCESS", "工程別の作業時間"),
  "labor-by-product": laborTable("PRODUCT", "製品別の作業時間", {
    screen: { hidden: ["手直し(時間)"] },
    link: {
      label: "製品名",
      permission: "products.view",
      href: (row) => (row.id ? `/products/${row.id}` : null),
    },
  }),
  "planned-hours-by-process": table<operations.PlannedProcess>({
    analysis: "labor",
    title: "工程別の予定と実績(完成した製造指示)",
    columns: () => [
      ["工程", (row) => row.name],
      ["製造指示(件)", (row) => (row.id ? count(row.orders) : ""), "number"],
      ...plannedColumns<operations.PlannedProcess>(),
    ],
    load: operations.plannedHoursByProcess,
    rowKey: (row) => row.id,
    total: (rows) => ({ id: "", name: "合計", orders: 0, ...plannedTotal(rows) }),
  }),
  "planned-hours-by-order": table<operations.PlannedOrder>({
    analysis: "labor",
    title: "製造指示別の予定と実績(完成した製造指示)",
    columns: () => [
      ["製造番号", (row) => row.number],
      ["製品コード", (row) => row.code],
      ["製品名", (row) => row.name],
      ["完成日", (row) => row.completedOn.replaceAll("-", "/")],
      ...plannedColumns<operations.PlannedOrder>(),
    ],
    load: operations.plannedHoursByOrder,
    rowKey: (row) => row.id,
    screen: { limit: 20 },
    total: (rows) => ({ id: "", number: "合計", code: "", name: "", completedOn: "", ...plannedTotal(rows) }),
    link: {
      label: "製造番号",
      permission: "productionOrders.view",
      href: (row) => (row.id ? `/production-orders/${row.id}` : null),
    },
  }),
  "costs-by-month": table<operations.CostMonth>({
    analysis: "costs",
    title: "月別の製造原価(完成した月)",
    columns: () => [
      ["月", monthOf],
      ["完成(件)", (row) => count(row.orders), "number"],
      ...costColumns<operations.CostMonth>(),
    ],
    load: operations.costsByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({ month: "", ...costTotal(rows) }),
  }),
  "costs-by-element": table<operations.CostElement>({
    analysis: "costs",
    title: "費目別の見込みと実際",
    columns: () => [
      ["費目", (row) => row.name],
      ["見込み(円)", (row) => yen(row.planned), "yen"],
      ["実際(円)", (row) => yen(row.actual), "yen"],
      ["差異(円)", (row) => yen(row.actual.sub(row.planned)), "yen"],
      ["差異率(%)", (row) => percentOf(row.actual.sub(row.planned), row.planned), "number"],
      ["構成比(%)", (row) => row.share, "number"],
    ],
    load: operations.costsByElement,
    rowKey: (row) => row.key,
    total: (rows) => ({
      key: "material",
      name: "合計",
      ...plannedTotal(rows),
      share: rows.some((row) => row.share) ? "100" : "",
    }),
  }),
  "costs-by-product": table<operations.CostProduct>({
    analysis: "costs",
    title: "製品別の製造原価",
    columns: () => [
      ["製品コード", (row) => row.code],
      ["製品名", (row) => row.name],
      ["完成数", (row) => (row.id ? row.quantity.toString() : ""), "number"],
      ["実際/単位(円)", (row) => (row.id && row.quantity.gt(0) ? yen(row.actual.div(row.quantity)) : ""), "yen"],
      ["標準/単位(円)", (row) => (row.id ? row.standardCost.toString() : ""), "yen"],
      ...costColumns<operations.CostProduct>(),
    ],
    load: operations.costsByProduct,
    rowKey: (row) => row.id,
    screen: { hidden: ["材料費(円)", "労務費(円)", "経費(円)", "外注費(円)", "販売金額(円)"] },
    total: (rows) => ({
      ...rows[0]!,
      id: "",
      code: "合計",
      name: "",
      quantity: sum([]),
      ...costTotal(rows),
    }),
    link: {
      label: "製品コード",
      permission: "costs.view",
      href: (row) => (row.id ? `/costs/products/${row.id}` : null),
    },
  }),
  "cost-variances": table<CostListRow>({
    analysis: "costs",
    title: "見込みとの差が大きい製造(20件まで)",
    columns: () => [
      ["製造番号", (row) => row.number],
      ["製品コード", (row) => row.item.code],
      ["製品名", (row) => row.item.name],
      ["完成日", (row) => businessToday(row.completedAt!).replaceAll("-", "/")],
      ["見込み(円)", (row) => yen(row.plannedTotal), "yen"],
      ["実際(円)", (row) => yen(row.actualTotal), "yen"],
      ["差異(円)", (row) => yen(row.variance), "yen"],
      ["差異率(%)", (row) => percentOf(row.variance, row.plannedTotal), "number"],
      ["材料費の差(円)", (row) => yen(row.actual.material.sub(row.planned.material)), "yen"],
      ["労務費の差(円)", (row) => yen(row.actual.labor.sub(row.planned.labor)), "yen"],
      ["経費の差(円)", (row) => yen(row.actual.overhead.sub(row.planned.overhead)), "yen"],
      ["外注費の差(円)", (row) => yen(row.actual.outsourcing.sub(row.planned.outsourcing)), "yen"],
    ],
    load: operations.largestVariances,
    rowKey: (row) => row.id,
    screen: { hidden: ["製品コード"] },
    link: { label: "製造番号", permission: "costs.view", href: (row) => `/costs/${row.id}` },
  }),
  "attendance-by-month": table<operations.AttendanceMonthRow>({
    analysis: "attendance",
    title: "月別の勤怠",
    columns: () => [
      ["月", monthOf],
      ["出勤した社員(名)", (row) => count(row.employees), "number"],
      ...attendanceColumns<operations.AttendanceMonthRow>(),
      ["残業/人(時間)", (row) => (row.month ? overtimePerPerson(row) : ""), "number"],
      ["残業の上限超(名)", (row) => count(row.overLimit), "number"],
    ],
    load: operations.attendanceByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({ month: "", ...operations.totalAttendance(rows) }),
  }),
  "attendance-by-department": table<operations.AttendanceDepartmentRow>({
    analysis: "attendance",
    title: "部署別の勤怠",
    columns: () => [
      ["部署", (row) => row.name],
      ["社員(名)", (row) => count(row.employees), "number"],
      ...attendanceColumns<operations.AttendanceDepartmentRow>(),
      ["残業/人(時間)", overtimePerPerson, "number"],
    ],
    load: operations.attendanceByDepartment,
    rowKey: (row) => row.name,
  }),
  "attendance-by-employee": table<operations.AttendanceEmployeeRow>({
    analysis: "attendance",
    title: "社員別の勤怠",
    columns: () => [
      ["社員番号", (row) => row.code],
      ["氏名", (row) => row.name],
      ["部署", (row) => row.department],
      ...attendanceColumns<operations.AttendanceEmployeeRow>(),
      ["残業が最多の月(時間)", (row) => hours(row.maxOvertimeMinutes), "number"],
      ["残業の上限超(か月)", (row) => count(row.overLimit), "number"],
    ],
    load: operations.attendanceByEmployee,
    rowKey: (row) => row.id,
    screen: { hidden: ["社員番号", "深夜(時間)"] },
    link: { label: "氏名", permission: "attendance.view", href: (row) => `/attendance/${row.id}` },
  }),
  "quality-by-month": table<operations.QualityMonth>({
    analysis: "quality",
    title: "月別の検査と不適合",
    columns: () => [
      ["月", monthOf],
      ...lotColumns<operations.QualityMonth>(),
      ["不適合の報告(件)", (row) => count(row.reports), "number"],
      ["完了した不適合(件)", (row) => count(row.closed), "number"],
      [
        "完了までの日数(平均)",
        (row) => (row.closed === 0 ? "" : toDecimal(row.closedDays).div(row.closed).toDecimalPlaces(1).toString()),
        "number",
      ],
    ],
    load: operations.qualityByMonth,
    rowKey: (row) => row.month,
    total: (rows) => ({
      month: "",
      ...lotTotal(rows),
      reports: countOf(rows, (row) => row.reports),
      closed: countOf(rows, (row) => row.closed),
      closedDays: countOf(rows, (row) => row.closedDays),
    }),
  }),
  "quality-by-type": table<operations.QualityType>({
    analysis: "quality",
    title: "検査の種類別の結果",
    columns: () => [["種類", (row) => INSPECTION_TYPE_LABELS[row.type]], ...lotColumns<operations.QualityType>()],
    load: operations.qualityByType,
    rowKey: (row) => row.type,
  }),
  "quality-by-category": table<operations.DefectCategoryTotal>({
    analysis: "quality",
    title: "不良の分類別の数",
    columns: () => [
      ["分類", (row) => row.name],
      ["作業中", (row) => row.work.toString(), "number"],
      ["工程内検査", (row) => row.process.toString(), "number"],
      ["最終検査", (row) => row.final.toString(), "number"],
      ["受入検査", (row) => row.receiving.toString(), "number"],
      ["合計", (row) => row.total.toString(), "number"],
      ["構成比(%)", (row) => row.share, "number"],
    ],
    load: operations.defectsByCategory,
    rowKey: (row) => row.id,
  }),
  "quality-by-item": table<operations.QualityItem>({
    analysis: "quality",
    title: "品目別の検査結果",
    columns: () => [
      ["品目コード", (row) => row.code],
      ["品名", (row) => row.name],
      ...lotColumns<operations.QualityItem>(),
      ["不適合の報告(件)", (row) => count(row.reports), "number"],
    ],
    load: operations.qualityByItem,
    rowKey: (row) => row.id,
    screen: { limit: 20 },
    link: {
      label: "品目コード",
      permission: "inspections.view",
      href: (row) => `/inspections?q=${encodeURIComponent(row.code)}`,
    },
  }),
  "quality-by-supplier": table<operations.QualitySupplier>({
    analysis: "quality",
    title: "仕入先別の受入検査",
    columns: () => [
      ["仕入先コード", (row) => row.code],
      ["仕入先", (row) => row.name],
      ...lotColumns<operations.QualitySupplier>(),
    ],
    load: operations.qualityBySupplier,
    rowKey: (row) => row.id,
    link: { label: "仕入先", permission: "suppliers.view", href: (row) => `/suppliers/${row.id}` },
  }),
};
