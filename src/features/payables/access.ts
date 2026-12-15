import type { Permission } from "@/lib/permissions";

/** 支払予定を見られる権限。発注や入荷の金額を見られる人(canViewMaterialCost)と同じ範囲にする */
export const PAYABLE_PERMISSIONS = ["materials.edit", "costs.view"] as const satisfies readonly Permission[];
