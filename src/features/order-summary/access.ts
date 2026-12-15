import type { Permission } from "@/lib/permissions";

/** 工数と原価の集計を見られる権限。作業時間だけを見る人と、原価を見る経理の、どちらも使う。原価と利益には costs.view が必要 */
export const SUMMARY_PERMISSIONS = ["workLogs.view", "costs.view"] as const satisfies readonly Permission[];
