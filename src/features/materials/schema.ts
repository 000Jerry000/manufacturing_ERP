import { z } from "zod";
import { itemFields, unitPrice } from "@/features/items/schema";
import {
  decimal,
  masterCode,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { toDecimal } from "@/lib/money";

const fields = z.object({
  ...itemFields,
  categoryId: requiredId("区分"),
  grade: optionalText(50),
  dimensions: optionalText(100),
  standardCost: unitPrice("標準仕入単価"),
  reorderPoint: decimal({ label: "発注点", integerDigits: 11, scale: 3 }),
  orderLot: positiveDecimal({ label: "発注単位", integerDigits: 11, scale: 3 }),
  defaultSupplierId: optionalId,
});

/** 安全在庫まで減ってから発注すると、届くまでに安全在庫を割り込む */
const coversSafetyStock = (value: { reorderPoint: string; safetyStock: string }) =>
  toDecimal(value.reorderPoint).gte(toDecimal(value.safetyStock));
const reorderPointIssue = { path: ["reorderPoint"], message: "安全在庫以上の数を入力してください" };

export const createMaterialSchema = fields
  .extend({ code: masterCode(30) })
  .refine(coversSafetyStock, reorderPointIssue);
export const updateMaterialSchema = versionedInput(fields.refine(coversSafetyStock, reorderPointIssue));

export type MaterialFormValues = z.input<typeof createMaterialSchema>;
export type CreateMaterialInput = z.output<typeof createMaterialSchema>;
export type MaterialInput = z.output<typeof fields>;

export const materialListSchema = z.object({
  q: listParams.text,
  category: listParams.code,
  status: listParams.choice(["active", "inactive", "all"], "active"),
  sort: listParams.choice(["code", "name", "updatedAt"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type MaterialListParams = z.output<typeof materialListSchema>;
