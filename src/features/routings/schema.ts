import { z } from "zod";
import { bomCalculationSchema } from "@/features/boms/schema";
import { listParams } from "@/lib/list-params";

export const routingListSchema = z.object({
  q: listParams.text,
  category: listParams.code,
  process: listParams.id,
  status: listParams.choice(["active", "NONE", "all"], "active"),
  sort: listParams.choice(["code", "name"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type RoutingListParams = z.output<typeof routingListSchema>;

/** 所要時間と日程を計算する条件。部品構成の計算と同じ項目を使う */
export const routingCalculationSchema = bomCalculationSchema;
export type RoutingCalculationParams = z.output<typeof routingCalculationSchema>;
