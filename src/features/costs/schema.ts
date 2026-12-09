import { z } from "zod";
import { listParams } from "@/lib/list-params";

export const COST_STATUS_LABELS = {
  COMPLETED: "完成",
  WIP: "仕掛中",
  ABORTED: "途中で中止",
  ALL: "すべて",
} as const;

export const costListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["COMPLETED", "WIP", "ABORTED", "ALL"], "COMPLETED"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(
    ["number", "completedAt", "actualTotal", "variance", "unitCost", "profit", "margin"],
    "completedAt",
  ),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type CostListParams = z.output<typeof costListSchema>;

export const productCostSchema = z.object({
  q: listParams.text,
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["code", "quantity", "unitCost", "actualTotal", "variance", "profit", "margin"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ProductCostParams = z.output<typeof productCostSchema>;

export const COST_HISTORY_STATES = { VALID: "有効", CANCELLED: "取消済" } as const;

export const costHistorySchema = z.object({
  q: listParams.text,
  state: listParams.choice(["ALL", "VALID", "CANCELLED"], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["confirmedAt", "number", "totalCost"], "confirmedAt"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type CostHistoryParams = z.output<typeof costHistorySchema>;

export const COST_ELEMENT_LABELS = {
  material: "材料費",
  labor: "労務費",
  overhead: "経費",
  outsourcing: "外注費",
} as const;
