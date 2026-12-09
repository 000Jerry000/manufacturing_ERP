/** はじめから用意するロールのコード。ほかのロールは、画面から追加できる */
export type SystemRoleCode =
  | "ADMIN"
  | "MANAGEMENT"
  | "SALES"
  | "PRODUCTION_MANAGER"
  | "PRODUCTION_WORKER"
  | "PURCHASING"
  | "ACCOUNTING"
  | "WAREHOUSE"
  | "HR";

/**
 * 権限カタログ。
 *
 * 権限は「モジュール.操作」の形で表す(例: salesOrders.edit)。
 * どのロールに何を付与しているかは role_permissions テーブルに保持し、
 * 存在しうる権限の一覧はここを唯一の定義とする。
 */
export const ACTION_LABELS = {
  view: "参照",
  edit: "登録・更新",
  approve: "承認",
} as const;

export type PermissionAction = keyof typeof ACTION_LABELS;

type ModuleDefinition = {
  label: string;
  actions: readonly PermissionAction[];
  /** システム管理者だけに許可し、権限設定画面では付与できない操作 */
  adminOnly?: readonly PermissionAction[];
};

export const MODULES = {
  customers: { label: "得意先", actions: ["view", "edit"] },
  suppliers: { label: "仕入先", actions: ["view", "edit"] },
  products: { label: "製品", actions: ["view", "edit"] },
  materials: { label: "材料", actions: ["view", "edit"] },
  quotations: { label: "見積", actions: ["view", "edit", "approve"] },
  salesOrders: { label: "受注", actions: ["view", "edit", "approve"] },
  shipments: { label: "出荷", actions: ["view", "edit"] },
  sales: { label: "売上", actions: ["view", "edit"] },
  productionPlans: { label: "生産計画", actions: ["view", "edit"] },
  productionOrders: { label: "製造指示", actions: ["view", "edit", "approve"] },
  processes: { label: "工程管理", actions: ["view", "edit"] },
  workLogs: { label: "作業実績", actions: ["view", "edit"] },
  inspections: { label: "品質検査", actions: ["view", "edit", "approve"] },
  costs: { label: "製造原価", actions: ["view", "edit"] },
  purchaseRequests: { label: "購買依頼", actions: ["view", "edit", "approve"] },
  purchaseOrders: { label: "発注", actions: ["view", "edit", "approve"] },
  goodsReceipts: { label: "入荷", actions: ["view", "edit"] },
  inventory: { label: "在庫", actions: ["view", "edit"] },
  stocktakes: { label: "棚卸", actions: ["view", "edit", "approve"] },
  invoices: { label: "請求", actions: ["view", "edit", "approve"] },
  payments: { label: "入金", actions: ["view", "edit"] },
  closing: { label: "月次締め", actions: ["view", "edit"] },
  attendance: { label: "勤怠", actions: ["view", "edit", "approve"] },
  employees: { label: "社員", actions: ["view", "edit"] },
  reports: { label: "経営分析", actions: ["view"] },
  users: { label: "利用者", actions: ["view", "edit"], adminOnly: ["edit"] },
  roles: { label: "ロール・権限", actions: ["view", "edit"], adminOnly: ["edit"] },
  settings: { label: "自社情報と設定", actions: ["view", "edit"] },
  auditLogs: { label: "監査ログ", actions: ["view"] },
} as const satisfies Record<string, ModuleDefinition>;

export type ModuleKey = keyof typeof MODULES;

export type Permission = {
  [K in ModuleKey]: `${K}.${(typeof MODULES)[K]["actions"][number]}`;
}[ModuleKey];

export const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[];

export function moduleDefinition(key: ModuleKey): ModuleDefinition {
  return MODULES[key];
}

export const ALL_PERMISSIONS: readonly Permission[] = MODULE_KEYS.flatMap((key) =>
  moduleDefinition(key).actions.map((action) => `${key}.${action}` as Permission),
);

/** 権限設定画面でロールに付与できる権限 */
export const GRANTABLE_PERMISSIONS: readonly Permission[] = ALL_PERMISSIONS.filter((permission) => {
  const [key, action] = permission.split(".") as [ModuleKey, PermissionAction];
  return !moduleDefinition(key).adminOnly?.includes(action);
});

/** 登録・更新や承認には参照が必須なので、不足していれば補う */
export function withRequiredViews(permissions: Iterable<Permission>): Permission[] {
  const result = new Set(permissions);
  for (const permission of [...result]) {
    result.add(`${permission.split(".")[0]}.view` as Permission);
  }
  return ALL_PERMISSIONS.filter((permission) => result.has(permission));
}

const view = (...keys: ModuleKey[]) => keys.map((key) => `${key}.view` as Permission);

/** そのモジュールで付与できる操作をすべて与える。承認を除く場合は withoutApprove を使う */
const full = (...keys: ModuleKey[]) =>
  GRANTABLE_PERMISSIONS.filter((permission) => keys.includes(permission.split(".")[0] as ModuleKey));

const withoutApprove = (...keys: ModuleKey[]) =>
  full(...keys).filter((permission) => !permission.endsWith(".approve"));

type RoleDefault = {
  name: string;
  description: string;
  permissions: readonly Permission[];
};

/** 初期データとして登録するロール。運用開始後の変更は DB 側が正となる */
export const ROLE_DEFAULTS: Record<SystemRoleCode, RoleDefault> = {
  ADMIN: {
    name: "システム管理者",
    description: "すべての機能と、利用者・権限の管理",
    permissions: [],
  },
  MANAGEMENT: {
    name: "経営層",
    description: "全部門の参照と、見積・受注・発注などの承認",
    permissions: GRANTABLE_PERMISSIONS.filter(
      (p) => p.endsWith(".view") || p.endsWith(".approve"),
    ),
  },
  SALES: {
    name: "営業",
    description: "見積から受注、出荷・売上の確認まで",
    permissions: [
      ...full("customers"),
      ...withoutApprove("quotations", "salesOrders"),
      ...view("products", "shipments", "sales", "productionPlans", "productionOrders"),
      ...view("inventory", "invoices", "payments"),
    ],
  },
  PRODUCTION_MANAGER: {
    name: "生産管理",
    description: "生産計画、製造指示、工程・品質・原価の管理",
    permissions: [
      ...full("products", "materials", "productionPlans", "productionOrders", "processes"),
      ...full("workLogs", "inspections", "costs"),
      ...withoutApprove("purchaseRequests"),
      ...view("salesOrders", "shipments", "purchaseOrders", "goodsReceipts"),
      ...view("inventory", "employees"),
    ],
  },
  PRODUCTION_WORKER: {
    name: "製造作業者",
    description: "製造指示の確認、作業実績と検査結果の入力",
    permissions: [
      ...withoutApprove("workLogs", "inspections"),
      ...view("productionOrders", "processes", "products", "materials"),
    ],
  },
  PURCHASING: {
    name: "購買",
    description: "仕入先管理、購買依頼の承認、材料の発注と入荷",
    permissions: [
      ...full("suppliers", "materials", "purchaseRequests", "goodsReceipts"),
      ...withoutApprove("purchaseOrders"),
      ...view("products", "productionPlans", "productionOrders", "inventory"),
    ],
  },
  ACCOUNTING: {
    name: "経理",
    description: "売上の確定、請求、入金消込、原価の管理",
    permissions: [
      ...full("sales", "invoices", "payments", "costs", "closing"),
      ...view("customers", "suppliers", "salesOrders", "shipments", "purchaseRequests", "purchaseOrders"),
      ...view("goodsReceipts", "reports", "settings"),
    ],
  },
  WAREHOUSE: {
    name: "倉庫",
    description: "入荷、在庫、棚卸、出荷",
    permissions: [
      ...full("goodsReceipts", "inventory", "shipments"),
      ...withoutApprove("stocktakes", "purchaseRequests"),
      ...view("products", "materials", "salesOrders", "purchaseOrders", "productionOrders"),
    ],
  },
  HR: {
    name: "人事",
    description: "社員情報と勤怠の管理",
    permissions: full("employees", "attendance"),
  },
};

/** 参照できる画面だけにリンクを付ける */
export const hrefIf = (permissions: ReadonlySet<Permission>, permission: Permission, href: string) =>
  permissions.has(permission) ? href : undefined;

export const ROLE_CODES = Object.keys(ROLE_DEFAULTS) as SystemRoleCode[];

const KNOWN_PERMISSIONS = new Set<string>(ALL_PERMISSIONS);

/** 割り当てたロールから、利用者の権限を求める */
export function resolvePermissions(
  roles: { code: string; permissions: { permission: string }[] }[],
): { isAdmin: boolean; permissions: ReadonlySet<Permission> } {
  if (roles.some((role) => role.code === "ADMIN")) {
    return { isAdmin: true, permissions: new Set(ALL_PERMISSIONS) };
  }
  const granted = roles.flatMap((role) => role.permissions.map((row) => row.permission));
  return {
    isAdmin: false,
    // 廃止済みの権限が DB に残っていても無視する
    permissions: new Set(granted.filter((p): p is Permission => KNOWN_PERMISSIONS.has(p))),
  };
}
