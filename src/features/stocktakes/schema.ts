import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { StocktakeStatus } from "@/generated/prisma/enums";
import { optionalDecimal, optionalText, requiredDate, requiredId, versionedId } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const STOCKTAKE_STATUS: Record<StocktakeStatus, { label: string; tone: StatusTone }> = {
  COUNTING: { label: "実施中", tone: "info" },
  PENDING: { label: "承認待ち", tone: "warning" },
  APPROVED: { label: "確定", tone: "success" },
  CANCELLED: { label: "取消", tone: "danger" },
};

export const stocktakeSchema = z.object({
  warehouseId: requiredId("倉庫"),
  countDate: requiredDate("棚卸日"),
  notes: optionalText(1000),
});

export type StocktakeFormValues = z.input<typeof stocktakeSchema>;
export type StocktakeInput = z.output<typeof stocktakeSchema>;

export const stocktakeCountSchema = versionedId.extend({
  lines: z
    .array(
      z.object({
        id: z.uuid(),
        /** 空欄は、まだ数えていないことを表す */
        countedQuantity: optionalDecimal({ label: "実棚数", integerDigits: 11, scale: 3 }),
        reason: optionalText(200),
      }),
    )
    .max(2000),
});

export type StocktakeCountFormValues = z.input<typeof stocktakeCountSchema>;
export type StocktakeCountInput = z.output<typeof stocktakeCountSchema>;

export const addStocktakeItemSchema = versionedId.extend({ itemId: requiredId("品目") });

const statuses = Object.keys(STOCKTAKE_STATUS) as StocktakeStatus[];

export const stocktakeListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...StocktakeStatus[]], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["number", "countDate"], "number"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type StocktakeListParams = z.output<typeof stocktakeListSchema>;
