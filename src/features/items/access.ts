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

/** 工程の時間単価 */
export const canViewProcessRate = (permissions: Permissions) =>
  permissions.has("processes.edit") || permissions.has("costs.view");

/** 在庫の評価単価と金額 */
export const canViewStockCost = (permissions: Permissions, type: ItemType) =>
  type === "MATERIAL" ? canViewMaterialCost(permissions) : canViewProductCost(permissions);
