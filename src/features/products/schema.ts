import { z } from "zod";
import { itemFields, unitPrice } from "@/features/items/schema";
import {
  decimal,
  integer,
  masterCode,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredDate,
  requiredId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

const fields = z.object({
  ...itemFields,
  categoryId: requiredId("区分"),
  drawingNumber: optionalText(50),
  revision: optionalText(10),
  customerId: optionalId,
  standardPrice: unitPrice("標準販売単価"),
  standardCost: unitPrice("標準原価"),
});

export const createProductSchema = fields.extend({ code: masterCode(30) });
export const updateProductSchema = versionedInput(fields);

export type ProductFormValues = z.input<typeof createProductSchema>;
export type CreateProductInput = z.output<typeof createProductSchema>;
export type ProductInput = z.output<typeof fields>;

export const productListSchema = z.object({
  q: listParams.text,
  category: listParams.code,
  status: listParams.choice(["active", "inactive", "all"], "active"),
  sort: listParams.choice(["code", "name", "updatedAt"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ProductListParams = z.output<typeof productListSchema>;

/** 部品構成表の 1 行。数量は製品 1 単位あたり */
const bomLineSchema = z.object({
  componentItemId: requiredId("部材"),
  quantity: positiveDecimal({ label: "数量", integerDigits: 10, scale: 4 }),
  lossRate: decimal({ label: "ロス率", integerDigits: 2, scale: 2 }),
  notes: optionalText(200),
});

export const bomSchema = z.object({
  effectiveFrom: requiredDate("適用開始日"),
  /** 変更の理由 */
  notes: optionalText(200),
  lines: z
    .array(bomLineSchema)
    .max(200, "200行以内で登録してください")
    .superRefine((lines, context) => {
      const seen = new Set<string>();
      lines.forEach((line, index) => {
        if (seen.has(line.componentItemId)) {
          context.addIssue({
            code: "custom",
            path: [index, "componentItemId"],
            message: "同じ部材が重複しています。数量をまとめてください",
          });
        }
        seen.add(line.componentItemId);
      });
    }),
});

export const updateBomSchema = versionedInput(bomSchema);

export type BomFormValues = z.input<typeof bomSchema>;
export type BomInput = z.output<typeof bomSchema>;

const minutes = (label: string, integerDigits: number, scale: number) => decimal({ label, integerDigits, scale });

const routingStepSchema = z.object({
  processId: requiredId("工程"),
  setupMinutes: minutes("段取り時間", 6, 1),
  runMinutes: minutes("加工時間", 6, 3),
  outsourceUnitPrice: decimal({ label: "外注単価", integerDigits: 12, scale: 2 }),
  outsourceDays: integer("外注日数", 365),
  notes: optionalText(200),
});

export const routingSchema = z.object({
  /** 変更の理由 */
  notes: optionalText(200),
  steps: z.array(routingStepSchema).max(50, "50工程以内で登録してください"),
});

export const updateRoutingSchema = versionedInput(routingSchema);

export type RoutingFormValues = z.input<typeof routingSchema>;
export type RoutingInput = z.output<typeof routingSchema>;
