import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { SupplierCategory } from "@/generated/prisma/enums";
import { SUPPLIER_CATEGORY_LABELS } from "@/features/suppliers/schema";
import { listParams } from "@/lib/list-params";

export const SUPPLIER_RATINGS = {
  A: { label: "A", description: "納期と品質の両方で、目標を達成", tone: "success" },
  B: { label: "B", description: "納期か品質のどちらかで、目標を達成", tone: "warning" },
  C: { label: "C", description: "納期も品質も、目標に届いていない", tone: "danger" },
} as const satisfies Record<string, { label: string; description: string; tone: StatusTone }>;

export type SupplierRating = keyof typeof SUPPLIER_RATINGS;

export const EVALUATION_MONTHS = { "3": "直近3か月", "6": "直近6か月", "12": "直近12か月" } as const;

const categories = Object.keys(SUPPLIER_CATEGORY_LABELS) as SupplierCategory[];

export const supplierPerformanceListSchema = z.object({
  q: listParams.text,
  months: listParams.choice(["3", "6", "12"], "6"),
  category: listParams.choice(["ALL", ...categories] as ["ALL", ...SupplierCategory[]], "ALL"),
  rating: listParams.choice(["ALL", "A", "B", "C"], "ALL"),
  sort: listParams.choice(["code", "lines", "onTimeRate", "defectRate", "averageDays", "amount"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type SupplierPerformanceListParams = z.output<typeof supplierPerformanceListSchema>;
