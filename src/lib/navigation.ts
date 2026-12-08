import { MASTER_PERMISSIONS } from "@/features/masters/access";
import { ANALYSIS_PERMISSIONS, REPORT_PERMISSIONS } from "@/features/reports/access";
import type { Permission } from "@/lib/permissions";

/** permission が配列の画面は、どれか 1 つの権限があれば開ける */
export type NavItem = { label: string; href: string; permission: Permission | readonly Permission[] };

export type NavGroupKey =
  | "sales"
  | "production"
  | "quality"
  | "purchasing"
  | "stock"
  | "finance"
  | "hr"
  | "masters"
  | "analysis"
  | "system";

export type NavGroup = { key: NavGroupKey; label: string; items: NavItem[] };

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    key: "sales",
    label: "販売管理",
    items: [
      { label: "見積", href: "/quotations", permission: "quotations.view" },
      { label: "受注", href: "/sales-orders", permission: "salesOrders.view" },
      { label: "出荷", href: "/shipments", permission: "shipments.view" },
      { label: "売上", href: "/sales", permission: "sales.view" },
    ],
  },
  {
    key: "production",
    label: "生産管理",
    items: [
      { label: "生産計画", href: "/production-plans", permission: "productionPlans.view" },
      { label: "製造指示", href: "/production-orders", permission: "productionOrders.view" },
      { label: "生産進捗", href: "/production-progress", permission: "productionOrders.view" },
      { label: "工程管理", href: "/processes", permission: "processes.view" },
      { label: "作業実績", href: "/work-logs", permission: "workLogs.view" },
      { label: "生産の完成", href: "/production-completions", permission: "productionOrders.view" },
      { label: "製造原価", href: "/costs", permission: "costs.view" },
    ],
  },
  {
    key: "quality",
    label: "品質管理",
    items: [
      { label: "品質検査", href: "/inspections", permission: "inspections.view" },
      { label: "不適合と対策", href: "/defect-reports", permission: "inspections.view" },
      { label: "検査基準", href: "/inspection-standards", permission: "inspections.view" },
      { label: "不良の分類", href: "/defect-categories", permission: "inspections.view" },
    ],
  },
  {
    key: "purchasing",
    label: "購買管理",
    items: [
      { label: "購買依頼", href: "/purchase-requests", permission: "purchaseRequests.view" },
      { label: "発注", href: "/purchase-orders", permission: "purchaseOrders.view" },
      { label: "入荷", href: "/goods-receipts", permission: "goodsReceipts.view" },
      { label: "購買履歴", href: "/purchase-history", permission: "purchaseOrders.view" },
      { label: "仕入先の評価", href: "/supplier-performance", permission: "purchaseOrders.view" },
    ],
  },
  {
    key: "stock",
    label: "在庫管理",
    items: [
      { label: "在庫の概況", href: "/stock-overview", permission: "inventory.view" },
      { label: "在庫照会", href: "/inventory", permission: "inventory.view" },
      { label: "棚卸", href: "/stocktakes", permission: "stocktakes.view" },
    ],
  },
  {
    key: "finance",
    label: "請求・入金",
    items: [
      { label: "請求", href: "/invoices", permission: "invoices.view" },
      { label: "入金", href: "/payments", permission: "payments.view" },
    ],
  },
  {
    key: "hr",
    label: "人事・勤怠",
    items: [
      { label: "勤怠", href: "/attendance", permission: "attendance.view" },
      { label: "休暇", href: "/leaves", permission: "attendance.view" },
      { label: "勤務予定", href: "/schedules", permission: "attendance.view" },
      { label: "社員", href: "/employees", permission: "employees.view" },
      { label: "部署", href: "/departments", permission: "employees.view" },
    ],
  },
  {
    key: "masters",
    label: "マスタ管理",
    items: [
      { label: "マスタの一覧", href: "/masters", permission: MASTER_PERMISSIONS },
      { label: "得意先", href: "/customers", permission: "customers.view" },
      { label: "仕入先", href: "/suppliers", permission: "suppliers.view" },
      { label: "製品", href: "/products", permission: "products.view" },
      { label: "製品の区分", href: "/product-categories", permission: "products.view" },
      { label: "材料", href: "/materials", permission: "materials.view" },
      { label: "材料の区分", href: "/material-categories", permission: "materials.view" },
      { label: "部品構成", href: "/boms", permission: "products.view" },
      { label: "工程順序", href: "/routings", permission: "products.view" },
      { label: "工程マスタ", href: "/process-master", permission: "processes.view" },
      { label: "稼働日カレンダー", href: "/calendar", permission: "productionPlans.view" },
    ],
  },
  {
    key: "analysis",
    label: "経営分析",
    items: [
      { label: "経営ダッシュボード", href: "/management", permission: "reports.view" },
      { label: "帳票", href: "/reports", permission: REPORT_PERMISSIONS },
      { label: "分析", href: "/analysis", permission: ANALYSIS_PERMISSIONS },
    ],
  },
  {
    key: "system",
    label: "システム管理",
    items: [
      { label: "利用者", href: "/users", permission: "users.view" },
      { label: "ロール・権限", href: "/roles", permission: "roles.view" },
      { label: "自社情報と設定", href: "/settings", permission: "settings.view" },
      { label: "監査ログ", href: "/audit-logs", permission: "auditLogs.view" },
    ],
  },
];

/** 権限のある項目だけに絞り込む。項目がなくなったグループは除く */
export function visibleNavigation(permissions: ReadonlySet<Permission>): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => [item.permission].flat().some((permission) => permissions.has(permission))),
  })).filter((group) => group.items.length > 0);
}
