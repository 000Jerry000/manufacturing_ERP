import { z } from "zod";
import { itemFields, unitPrice } from "@/features/items/schema";
import {
  masterCode,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

const fields = z.object({
  ...itemFields,
  categoryId: requiredId("区分"),
  grade: optionalText(50),
  dimensions: optionalText(100),
  standardCost: unitPrice("標準仕入単価"),
  orderLot: positiveDecimal({ label: "発注単位", integerDigits: 11, scale: 3 }),
  defaultSupplierId: optionalId,
});

export const createMaterialSchema = fields.extend({ code: masterCode(30) });
export const updateMaterialSchema = versionedInput(fields);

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
