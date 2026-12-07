import type { Permission } from "@/lib/permissions";

export type NavItem = {
  label: string;
  href: string;
  permission: Permission;
  /** 開発フェーズ未到達の画面。メニューには「準備中」と表示し、リンクにはしない */
  upcoming?: true;
};

export type NavGroupKey =
  | "sales"
  | "production"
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
      { label: "見積", href: "/quotations", permission: "quotations.view", upcoming: true },
      { label: "受注", href: "/sales-orders", permission: "salesOrders.view", upcoming: true },
      { label: "出荷", href: "/shipments", permission: "shipments.view", upcoming: true },
      { label: "売上", href: "/sales", permission: "sales.view", upcoming: true },
    ],
  },
  {
    key: "production",
    label: "生産管理",
    items: [
      { label: "生産計画", href: "/production-plans", permission: "productionPlans.view", upcoming: true },
      { label: "製造指示", href: "/production-orders", permission: "productionOrders.view", upcoming: true },
      { label: "工程管理", href: "/processes", permission: "processes.view", upcoming: true },
      { label: "作業実績", href: "/work-logs", permission: "workLogs.view", upcoming: true },
      { label: "品質検査", href: "/inspections", permission: "inspections.view", upcoming: true },
      { label: "製造原価", href: "/costs", permission: "costs.view", upcoming: true },
    ],
  },
  {
    key: "purchasing",
    label: "購買管理",
    items: [
      { label: "発注", href: "/purchase-orders", permission: "purchaseOrders.view", upcoming: true },
      { label: "入荷", href: "/goods-receipts", permission: "goodsReceipts.view", upcoming: true },
    ],
  },
  {
    key: "stock",
    label: "在庫管理",
    items: [
      { label: "在庫照会", href: "/inventory", permission: "inventory.view", upcoming: true },
      { label: "棚卸", href: "/stocktakes", permission: "stocktakes.view", upcoming: true },
    ],
  },
  {
    key: "finance",
    label: "請求・入金",
    items: [
      { label: "請求", href: "/invoices", permission: "invoices.view", upcoming: true },
      { label: "入金", href: "/payments", permission: "payments.view", upcoming: true },
    ],
  },
  {
    key: "hr",
    label: "人事・勤怠",
    items: [
      { label: "勤怠", href: "/attendance", permission: "attendance.view", upcoming: true },
      { label: "社員", href: "/employees", permission: "employees.view", upcoming: true },
    ],
  },
  {
    key: "masters",
    label: "マスタ管理",
    items: [
      { label: "得意先", href: "/customers", permission: "customers.view", upcoming: true },
      { label: "仕入先", href: "/suppliers", permission: "suppliers.view", upcoming: true },
      { label: "製品", href: "/products", permission: "products.view", upcoming: true },
      { label: "材料", href: "/materials", permission: "materials.view", upcoming: true },
    ],
  },
  {
    key: "analysis",
    label: "経営分析",
    items: [{ label: "レポート", href: "/reports", permission: "reports.view", upcoming: true }],
  },
  {
    key: "system",
    label: "システム管理",
    items: [
      { label: "利用者", href: "/users", permission: "users.view" },
      { label: "ロール・権限", href: "/roles", permission: "roles.view" },
      { label: "自社情報", href: "/settings", permission: "settings.view" },
      { label: "監査ログ", href: "/audit-logs", permission: "auditLogs.view" },
    ],
  },
];

/** 権限のある項目だけに絞り込む。項目がなくなったグループは除く */
export function visibleNavigation(permissions: ReadonlySet<Permission>): NavGroup[] {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => permissions.has(item.permission)),
  })).filter((group) => group.items.length > 0);
}
