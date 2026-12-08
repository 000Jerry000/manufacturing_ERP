import { canViewMaterialCost, canViewStockCost } from "@/features/items/access";
import type { MonthRange } from "@/features/reports/period";
import type { Column } from "@/lib/audit";
import { Decimal, sum } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { monthLabel } from "@/lib/work-calendar";

/** 分析の種類と、表の定義に使う共通の部品 */

export type Permissions = ReadonlySet<Permission>;

const allows = (permission: Permission) => (permissions: Permissions) => permissions.has(permission);
const canViewReports = allows("reports.view");

/** 分析の画面と、その表を使える人。売上の集計だけは、売上の画面からも使う */
export const REPORTS = {
  management: { label: "全体", href: "/management", allowed: canViewReports },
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
  // 原価・勤怠・品質は、それぞれの業務を見られる人も使う
  labor: { label: "労務", href: "/analysis/labor", allowed: allows("costs.view") },
  costs: { label: "原価", href: "/analysis/costs", allowed: allows("costs.view") },
  attendance: { label: "勤怠", href: "/analysis/attendance", allowed: allows("attendance.view") },
  quality: { label: "品質", href: "/analysis/quality", allowed: allows("inspections.view") },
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
  /** 列や行が多い表で、画面に表示しない列と、画面に表示する行数。出力には、すべて含める */
  screen?: { hidden?: readonly string[]; limit?: number };
  /** 関連する画面へのリンクを付ける列 */
  link?: { label: string; permission: Permission; href: (row: Row) => string | null };
};

export const table = <Row>(definition: ReportTableDefinition<Row>) => definition;

export const yen = (value: Decimal) => value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString();
export const count = (value: number) => String(value);
export const hours = (minutes: number) => (minutes / 60).toFixed(1);
export const totalOf = <Row>(rows: Row[], value: (row: Row) => Decimal) => sum(rows.map(value));
export const countOf = <Row>(rows: Row[], value: (row: Row) => number) => rows.reduce((total, row) => total + value(row), 0);

export const monthOf = (row: { month: string }) => (row.month ? monthLabel(row.month) : "合計");
