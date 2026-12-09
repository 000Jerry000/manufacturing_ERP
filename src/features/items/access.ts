import type { ItemType } from "@/generated/prisma/enums";
import type { Permission } from "@/lib/permissions";

/**
 * 価格を見られる人の範囲。
 * 製品や材料の画面は現場や倉庫も使うため、参照権限だけでは単価・原価を表示しない。
 */
type Permissions = ReadonlySet<Permission>;

export const canViewSalesPrice = (permissions: Permissions) =>
  permissions.has("products.edit") ||
  permissions.has("quotations.view") ||
  permissions.has("sales.view");

export const canViewProductCost = (permissions: Permissions) =>
  permissions.has("products.edit") || permissions.has("costs.view");

export const canViewMaterialCost = (permissions: Permissions) =>
  permissions.has("materials.edit") || permissions.has("costs.view");

const PRICE_SORT_KEYS: readonly string[] = ["unitPrice", "amount", "subtotal", "totalAmount"];

/** 単価や金額を見られない人には、並び順からも分からないようにする。URL で指定されても、既定の並びに戻す */
export const withPriceSort = <Params extends { sort: string }>(
  params: Params,
  showPrice: boolean,
  fallback: Params["sort"],
): Params => (showPrice || !PRICE_SORT_KEYS.includes(params.sort) ? params : { ...params, sort: fallback });

/** 工程の時間単価 */
export const canViewProcessRate = (permissions: Permissions) =>
  permissions.has("processes.edit") || permissions.has("costs.view");

/** 作業実績の労務費。社員ごとの時間単価が分かるため、原価を見られる人だけに示す */
export const canViewLaborCost = (permissions: Permissions) => permissions.has("costs.view");

/** 在庫の評価単価と金額 */
export const canViewStockCost = (permissions: Permissions, type: ItemType) =>
  type === "MATERIAL" ? canViewMaterialCost(permissions) : canViewProductCost(permissions);

/** 材料と製品を合わせた金額は、両方を見られる人だけに示す */
export const canViewAllStockCost = (permissions: Permissions) =>
  canViewMaterialCost(permissions) && canViewProductCost(permissions);
