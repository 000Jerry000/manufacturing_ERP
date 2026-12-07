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
  sort: listParams.choice(["number", "completedAt"], "completedAt"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type CostListParams = z.output<typeof costListSchema>;
