import type { AuditAction } from "@/generated/prisma/enums";
import { NAV_GROUP_LABELS, type NavGroupKey } from "@/lib/navigation";

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  LOGIN: "ログイン",
  LOGIN_FAILED: "ログイン失敗",
  LOGOUT: "ログアウト",
  CREATE: "登録",
  UPDATE: "更新",
  DELETE: "削除",
  STATUS_CHANGE: "状態変更",
  PERMISSION_CHANGE: "権限変更",
  PASSWORD_CHANGE: "パスワード変更",
  PASSWORD_RESET: "パスワード再発行",
  EXPORT: "データ出力",
};

/** 監査対象の種類と表示名。モジュール追加時に追記する */
export const AUDIT_ENTITIES = {
  user: "利用者",
  role: "ロール・権限",
  customer: "得意先",
  supplier: "仕入先",
  product: "製品",
  material: "材料",
  productCategory: "製品の区分",
  materialCategory: "材料の区分",
  employee: "社員",
  department: "部署",
  quotation: "見積",
  salesOrder: "受注",
  process: "工程",
  costRate: "原価の基準と単価",
  calendar: "稼働日カレンダー",
  productionOrder: "生産計画・製造指示",
  purchaseRequest: "購買依頼",
  purchaseOrder: "発注",
  goodsReceipt: "入荷",
  purchaseReturn: "仕入先への返品",
  workLog: "作業実績",
  inspection: "品質検査",
  inspectionStandard: "検査基準",
  defectCategory: "不良の分類",
  defectReport: "不適合",
  shipment: "出荷",
  sale: "売上",
  priorSale: "導入前の売上",
  invoice: "請求",
  payment: "入金",
  monthlyClosing: "月次締め",
  stocktake: "棚卸",
  attendance: "勤怠",
  attendanceCorrection: "勤怠の修正",
  leaveRequest: "休暇の申請",
  leaveGrant: "有給休暇の付与",
  workPattern: "勤務パターン",
  employeeShift: "勤務予定",
  warehouse: "倉庫",
  storageLocation: "棚番",
  stock: "在庫",
  companySetting: "自社情報と設定",
  notificationSetting: "通知の設定",
  report: "帳票と分析",
  auditLog: "監査ログ",
} as const;

export type AuditEntityType = keyof typeof AUDIT_ENTITIES;

type AuditModule = { label: string; entities: readonly AuditEntityType[] };

/** 監査ログを業務の単位で探すための分類。画面のメニューと同じ分け方にする */
export const AUDIT_MODULES = {
  sales: { label: NAV_GROUP_LABELS.sales, entities: ["quotation", "salesOrder", "sale", "priorSale", "customer"] },
  production: {
    label: NAV_GROUP_LABELS.production,
    entities: ["productionOrder", "product", "productCategory", "process", "calendar"],
  },
  purchasing: {
    label: NAV_GROUP_LABELS.purchasing,
    entities: [
      "purchaseRequest",
      "purchaseOrder",
      "goodsReceipt",
      "purchaseReturn",
      "supplier",
      "material",
      "materialCategory",
    ],
  },
  stock: { label: NAV_GROUP_LABELS.stock, entities: ["stock", "stocktake", "warehouse", "storageLocation"] },
  costing: { label: NAV_GROUP_LABELS.costing, entities: ["workLog", "costRate"] },
  quality: {
    label: NAV_GROUP_LABELS.quality,
    entities: ["inspection", "inspectionStandard", "defectCategory", "defectReport"],
  },
  shipping: { label: NAV_GROUP_LABELS.shipping, entities: ["shipment"] },
  finance: { label: NAV_GROUP_LABELS.finance, entities: ["invoice", "payment", "monthlyClosing"] },
  hr: {
    label: NAV_GROUP_LABELS.hr,
    entities: [
      "attendance",
      "attendanceCorrection",
      "leaveRequest",
      "leaveGrant",
      "workPattern",
      "employeeShift",
      "employee",
      "department",
    ],
  },
  analysis: { label: NAV_GROUP_LABELS.analysis, entities: ["report"] },
  system: {
    label: NAV_GROUP_LABELS.system,
    entities: ["user", "role", "companySetting", "notificationSetting", "auditLog"],
  },
} as const satisfies Partial<Record<NavGroupKey, AuditModule>>;

export type AuditModuleKey = keyof typeof AUDIT_MODULES;

export function auditModuleLabel(entityType: string): string {
  const found = Object.values(AUDIT_MODULES).find(({ entities }: AuditModule) =>
    entities.includes(entityType as AuditEntityType),
  );
  return found?.label ?? "";
}

export type AuditChanges = Record<string, { before: string; after: string }>;

export function auditEntityLabel(entityType: string): string {
  return AUDIT_ENTITIES[entityType as AuditEntityType] ?? entityType;
}

/**
 * 変更前後を比較し、変わった項目だけを表示名つきで返す。
 * labels に列挙した項目のみ比較するため、記録してはいけない値は labels に含めないこと。
 */
export function diffChanges<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  labels: Partial<Record<keyof T, string>>,
): AuditChanges {
  const changes: AuditChanges = {};
  for (const key of Object.keys(labels) as (keyof T)[]) {
    if (!(key in after)) continue;
    const from = displayValue(before[key]);
    const to = displayValue(after[key]);
    if (from !== to) changes[labels[key]!] = { before: from, after: to };
  }
  return changes;
}

/**
 * 項目の表示名と、その値の求め方。監査ログと CSV・Excel 出力で同じ定義を使う。
 * type に number か yen を指定した項目は、Excel では数値のセルになる。yen は、Excel と PDF で「¥1,200」と表示する。
 */
export type Column<Row> = readonly [label: string, value: (row: Row) => string, type?: NumericType];

type NumericType = "number" | "yen";

export const isNumeric = (type: NumericType | undefined): type is NumericType => type !== undefined;

export type Description = Record<string, string>;

export function describe<Row>(columns: readonly Column<Row>[], row: Row): Description {
  return Object.fromEntries(columns.map(([label, value]) => [label, value(row)]));
}

export function diffDescriptions(before: Description, after: Description): AuditChanges {
  const changes: AuditChanges = {};
  for (const [label, value] of Object.entries(after)) {
    const previous = before[label] ?? "";
    if (previous !== value) changes[label] = { before: previous, after: value };
  }
  return changes;
}

/** 削除した記録の、消える前の内容。空だった項目は残さない */
export function removedDescription(before: Description): AuditChanges {
  return Object.fromEntries(
    Object.entries(before)
      .filter(([, value]) => value !== "")
      .map(([label, value]) => [label, { before: value, after: "" }]),
  );
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "はい" : "いいえ";
  return String(value);
}
