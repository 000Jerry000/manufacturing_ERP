import { z } from "zod";
import { listParams } from "@/lib/list-params";

export const COMPLETION_VIEWS = { WAITING: "完成を待つもの", COMPLETED: "完成したもの" } as const;

export const completionListSchema = z.object({
  q: listParams.text,
  view: listParams.choice(["WAITING", "COMPLETED"], "WAITING"),
  department: listParams.id,
  /** 完成した日。完成を待つものでは使わない */
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "dueDate", "completedAt"], "dueDate"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type CompletionListParams = z.output<typeof completionListSchema>;
