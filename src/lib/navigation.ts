import { MASTER_PERMISSIONS } from "@/features/masters/access";
import { SUMMARY_PERMISSIONS } from "@/features/order-summary/access";
import { PAYABLE_PERMISSIONS } from "@/features/payables/access";
import { ANALYSIS_PERMISSIONS, REPORT_PERMISSIONS } from "@/features/reports/access";
import type { Permission } from "@/lib/permissions";

export type NavItem = {
  label: string;
  href: string;
  /** 配列の画面は、どれか 1 つの権限があれば開ける。省略すると、ログインした人の全員が開ける */
  permission?: Permission | readonly Permission[];
  /** 業務で使う前に登録しておくもの。グループの中で、日々の画面と分けて並べる */
  isMaster?: boolean;
};

/** 業務の分け方。メニュー、パンくずリスト、監査ログの業務、権限の表で、同じ名前と順番を使う */
export const NAV_GROUP_LABELS = {
  dashboard: "ダッシュボード",
  sales: "販売管理",
  production: "生産管理",
  purchasing: "購買管理",
  stock: "在庫管理",
  costing: "工数・原価管理",
  quality: "品質管理",
  shipping: "出荷管理",
  finance: "請求・入金管理",
  hr: "勤怠・人事管理",
  analysis: "帳票・分析",
  system: "システム管理",
} as const;

export type NavGroupKey = keyof typeof NAV_GROUP_LABELS;

/** 仕事の流れの順のメニューだけで使うグループ */
export const FLOW_GROUP_LABELS = {
  order: "見積・受注",
  inhouse: "① 社内加工",
  subcontract: "② 外注加工・発注",
  billing: "売上・請求・入金",
  summary: "③ 集計",
  master: "マスタ",
  more: "そのほかの機能",
} as const;

export type MenuGroupKey = NavGroupKey | keyof typeof FLOW_GROUP_LABELS;

export type NavGroup = { key: MenuGroupKey; label: string; items: readonly NavItem[] };

const ITEMS: Record<NavGroupKey, readonly NavItem[]> = {
  dashboard: [
    { label: "ホーム", href: "/" },
    { label: "経営ダッシュボード", href: "/management", permission: "reports.view" },
    { label: "通知", href: "/notifications" },
  ],
  sales: [
    { label: "見積", href: "/quotations", permission: "quotations.view" },
    { label: "受注", href: "/sales-orders", permission: "salesOrders.view" },
    { label: "売上", href: "/sales", permission: "sales.view" },
    { label: "得意先", href: "/customers", permission: "customers.view", isMaster: true },
  ],
  production: [
    { label: "生産計画", href: "/production-plans", permission: "productionPlans.view" },
    { label: "指示書", href: "/production-orders", permission: "productionOrders.view" },
    { label: "生産進捗", href: "/production-progress", permission: "productionOrders.view" },
    { label: "工程管理", href: "/processes", permission: "processes.view" },
    { label: "生産の完成", href: "/production-completions", permission: "productionOrders.view" },
    { label: "製品", href: "/products", permission: "products.view", isMaster: true },
    { label: "製品の区分", href: "/product-categories", permission: "products.view", isMaster: true },
    { label: "部品構成", href: "/boms", permission: "products.view", isMaster: true },
    { label: "工程順序", href: "/routings", permission: "products.view", isMaster: true },
    { label: "工程マスタ", href: "/process-master", permission: "processes.view", isMaster: true },
    { label: "稼働日カレンダー", href: "/calendar", permission: "productionPlans.view", isMaster: true },
  ],
  purchasing: [
    { label: "購買依頼", href: "/purchase-requests", permission: "purchaseRequests.view" },
    { label: "発注", href: "/purchase-orders", permission: "purchaseOrders.view" },
    { label: "入荷・検収", href: "/goods-receipts", permission: "goodsReceipts.view" },
    { label: "支払予定", href: "/payables", permission: PAYABLE_PERMISSIONS },
    { label: "購買履歴", href: "/purchase-history", permission: "purchaseOrders.view" },
    { label: "仕入先の評価", href: "/supplier-performance", permission: "purchaseOrders.view" },
    { label: "仕入先", href: "/suppliers", permission: "suppliers.view", isMaster: true },
    { label: "材料", href: "/materials", permission: "materials.view", isMaster: true },
    { label: "材料の区分", href: "/material-categories", permission: "materials.view", isMaster: true },
  ],
  stock: [
    { label: "在庫の概況", href: "/stock-overview", permission: "inventory.view" },
    { label: "在庫照会", href: "/inventory", permission: "inventory.view" },
    { label: "棚卸", href: "/stocktakes", permission: "stocktakes.view" },
    { label: "倉庫と棚番", href: "/inventory/warehouses", permission: "inventory.view", isMaster: true },
  ],
  costing: [
    { label: "作業実績", href: "/work-logs", permission: "workLogs.view" },
    { label: "作業時間の集計", href: "/work-logs/summary", permission: "workLogs.view" },
    { label: "工数と原価の集計", href: "/summary", permission: SUMMARY_PERMISSIONS },
    { label: "製造原価", href: "/costs", permission: "costs.view" },
    { label: "単価と配賦", href: "/costs/rates", permission: "costs.view", isMaster: true },
  ],
  quality: [
    { label: "品質検査", href: "/inspections", permission: "inspections.view" },
    { label: "不適合と対策", href: "/defect-reports", permission: "inspections.view" },
    { label: "検査基準", href: "/inspection-standards", permission: "inspections.view", isMaster: true },
    { label: "不良の分類", href: "/defect-categories", permission: "inspections.view", isMaster: true },
  ],
  shipping: [
    { label: "出荷予定", href: "/shipments/waiting", permission: "shipments.view" },
    { label: "出荷", href: "/shipments", permission: "shipments.view" },
  ],
  finance: [
    { label: "請求", href: "/invoices", permission: "invoices.view" },
    { label: "売掛金", href: "/invoices/receivables", permission: "invoices.view" },
    { label: "入金", href: "/payments", permission: "payments.view" },
    { label: "月次締め", href: "/monthly-closing", permission: "closing.view" },
  ],
  hr: [
    { label: "自分の勤怠", href: "/my-attendance" },
    { label: "勤怠", href: "/attendance", permission: "attendance.view" },
    { label: "休暇", href: "/leaves", permission: "attendance.view" },
    { label: "勤務予定", href: "/schedules", permission: "attendance.view" },
    { label: "社員", href: "/employees", permission: "employees.view", isMaster: true },
    { label: "部署", href: "/departments", permission: "employees.view", isMaster: true },
  ],
  analysis: [
    { label: "帳票", href: "/reports", permission: REPORT_PERMISSIONS },
    { label: "分析", href: "/analysis", permission: ANALYSIS_PERMISSIONS },
  ],
  system: [
    { label: "利用者", href: "/users", permission: "users.view" },
    { label: "ロール・権限", href: "/roles", permission: "roles.view" },
    { label: "自社情報と設定", href: "/settings", permission: "settings.view" },
    { label: "マスタの一覧", href: "/masters", permission: MASTER_PERMISSIONS },
    { label: "監査ログ", href: "/audit-logs", permission: "auditLogs.view" },
  ],
};

export const NAV_GROUPS: readonly NavGroup[] = (Object.keys(NAV_GROUP_LABELS) as NavGroupKey[]).map((key) => ({
  key,
  label: NAV_GROUP_LABELS[key],
  items: ITEMS[key],
}));

const STANDARD_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

/** 標準のメニューの項目を、権限はそのままで、別の名前で並べる */
function pick(...hrefs: (string | readonly [href: string, label: string])[]): NavItem[] {
  return hrefs.map((target) => {
    const [href, label] = typeof target === "string" ? [target] : target;
    const { permission, ...item } = STANDARD_ITEMS.find((row) => row.href === href)!;
    return { label: label ?? item.label, href, permission };
  });
}

/**
 * 見積から集計までを、仕事の流れの順に並べたメニュー。毎日使う画面を上に、省くことのできる画面を「そのほかの機能」に
 * まとめる。開ける画面は、標準のメニューと変わらない。
 */
export const FLOW_GROUPS: readonly NavGroup[] = [
  {
    key: "dashboard",
    label: NAV_GROUP_LABELS.dashboard,
    items: pick("/", "/notifications", "/management"),
  },
  { key: "order", label: FLOW_GROUP_LABELS.order, items: pick("/quotations", "/sales-orders") },
  {
    key: "inhouse",
    label: FLOW_GROUP_LABELS.inhouse,
    items: pick("/production-orders", ["/work-logs", "工数の入力"], "/production-progress"),
  },
  {
    key: "subcontract",
    label: FLOW_GROUP_LABELS.subcontract,
    items: [
      { label: "外注の手配", href: "/purchase-orders/subcontract", permission: "purchaseOrders.view" },
      ...pick("/purchase-orders", "/goods-receipts", "/payables"),
    ],
  },
  {
    key: "billing",
    label: FLOW_GROUP_LABELS.billing,
    items: pick("/sales", "/invoices", "/payments", "/invoices/receivables"),
  },
  { key: "summary", label: FLOW_GROUP_LABELS.summary, items: pick("/summary", "/costs", "/analysis", "/reports") },
  { key: "stock", label: NAV_GROUP_LABELS.stock, items: ITEMS.stock },
  {
    key: "hr",
    label: "勤怠管理",
    items: pick("/my-attendance", "/attendance", "/leaves", "/schedules"),
  },
  {
    key: "master",
    label: FLOW_GROUP_LABELS.master,
    items: pick(
      "/customers",
      "/suppliers",
      "/products",
      "/materials",
      "/process-master",
      "/employees",
      "/departments",
      "/costs/rates",
      "/product-categories",
      "/material-categories",
      "/defect-categories",
      "/calendar",
      "/masters",
    ),
  },
  {
    key: "more",
    label: FLOW_GROUP_LABELS.more,
    items: pick(
      "/production-plans",
      "/processes",
      "/production-completions",
      "/boms",
      "/routings",
      "/purchase-requests",
      "/purchase-history",
      "/supplier-performance",
      "/work-logs/summary",
      "/inspections",
      "/defect-reports",
      "/inspection-standards",
      "/shipments/waiting",
      "/shipments",
      "/monthly-closing",
    ),
  },
  { key: "system", label: NAV_GROUP_LABELS.system, items: pick("/users", "/roles", "/settings", "/audit-logs") },
];

/** 設定「仕事の流れの順のメニュー」に応じた、メニューのグループ */
export const navGroupsOf = (usesFlowMenu: boolean) => (usesFlowMenu ? FLOW_GROUPS : NAV_GROUPS);

/** 権限のある項目だけに絞り込む。項目がなくなったグループは除く */
export function visibleNavigation(permissions: ReadonlySet<Permission>, usesFlowMenu = false): NavGroup[] {
  return navGroupsOf(usesFlowMenu)
    .map((group) => ({
      ...group,
      items: group.items.filter(
        ({ permission }) => !permission || [permission].flat().some((name) => permissions.has(name)),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

/**
 * 開いている画面が、どのグループのどの項目にあたるかを返す。
 * 詳細や編集の画面は、一覧の項目に含める。当てはまる項目が複数あるときは、URL の長いほうを選ぶ
 */
export function locateScreen(pathname: string, groups: readonly NavGroup[] = NAV_GROUPS) {
  let found: { group: NavGroup; item: NavItem } | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      const matches = pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`));
      if (matches && item.href.length > (found?.item.href.length ?? 0)) found = { group, item };
    }
  }
  return found;
}
