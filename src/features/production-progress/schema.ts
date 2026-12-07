import { z } from "zod";
import { listParams } from "@/lib/list-params";

/** 実績を集計する期間(今日までの稼働日) */
export const PERIODS = { "10": "直近10稼働日", "20": "直近20稼働日", "40": "直近40稼働日" } as const;

export const overviewSchema = z.object({
  department: listParams.id,
  period: listParams.choice(["10", "20", "40"], "20"),
});

export type OverviewParams = z.output<typeof overviewSchema>;

export const boardParamsSchema = z.object({ department: listParams.id });

export const scheduleSchema = z.object({ department: listParams.id, from: listParams.date });

export const PROGRESS_FILTERS = {
  ALL: "製造中のものすべて",
  BEHIND: "予定より進んでいない",
  DELAYED: "遅れ・遅れ見込み",
} as const;

export const progressListSchema = z.object({
  q: listParams.text,
  department: listParams.id,
  state: listParams.choice(["ALL", "BEHIND", "DELAYED"], "ALL"),
  sort: listParams.choice(["dueDate", "number", "gap"], "dueDate"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ProgressListParams = z.output<typeof progressListSchema>;
