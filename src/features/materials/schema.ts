import { z } from "zod";
import { itemFields, unitPrice } from "@/features/items/schema";
import type { MaterialCategory } from "@/generated/prisma/enums";
import {
  enumOf,
  masterCode,
  optionalId,
  optionalText,
  positiveDecimal,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const MATERIAL_CATEGORY_LABELS: Record<MaterialCategory, string> = {
  STEEL: "鋼材",
  STAINLESS: "ステンレス",
  ALUMINUM: "アルミ",
  COPPER: "銅・真鍮",
  RESIN: "樹脂",
  PURCHASED_PART: "購入部品",
  CONSUMABLE: "副資材",
};

const fields = z.object({
  ...itemFields,
  category: enumOf(MATERIAL_CATEGORY_LABELS, "区分"),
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

const categories = Object.keys(MATERIAL_CATEGORY_LABELS) as MaterialCategory[];

export const materialListSchema = z.object({
  q: listParams.text,
  category: listParams.choice(["ALL", ...categories] as ["ALL", ...MaterialCategory[]], "ALL"),
  status: listParams.choice(["active", "inactive", "all"], "active"),
  sort: listParams.choice(["code", "name", "updatedAt"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type MaterialListParams = z.output<typeof materialListSchema>;
