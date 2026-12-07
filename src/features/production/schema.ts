import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { OperationStatus, ProductionOrderStatus, ProductionPriority } from "@/generated/prisma/enums";
import {
  enumOf,
  idInput,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredDate,
  requiredId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const PRODUCTION_STATUS: Record<ProductionOrderStatus, { label: string; tone: StatusTone }> = {
  PLANNED: { label: "計画", tone: "neutral" },
  RELEASED: { label: "指示済", tone: "info" },
  IN_PROGRESS: { label: "製造中", tone: "warning" },
  INSPECTION: { label: "検査待ち", tone: "warning" },
  COMPLETED: { label: "完成", tone: "success" },
  CANCELLED: { label: "取消", tone: "danger" },
};

export const OPERATION_STATUS: Record<OperationStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: "未着手", tone: "neutral" },
  IN_PROGRESS: { label: "作業中", tone: "warning" },
  COMPLETED: { label: "完了", tone: "success" },
};

/** 完成も取消もしていない状態 */
export const OPEN_PRODUCTION_STATUSES = ["PLANNED", "RELEASED", "IN_PROGRESS", "INSPECTION"] as const;

export const PRIORITY_LABELS: Record<ProductionPriority, string> = {
  NORMAL: "通常",
  HIGH: "優先",
  URGENT: "至急",
};

export const SCHEDULE_LABELS = {
  BACKWARD: "完了予定日から逆算する",
  FORWARD: "開始予定日から順に割り付ける",
} as const;

export const productionPlanSchema = z.object({
  itemId: requiredId("製品"),
  salesOrderLineId: optionalId,
  quantity: positiveDecimal({ label: "数量", integerDigits: 11, scale: 3 }),
  dueDate: requiredDate("完成が必要な日"),
  schedule: z.enum(["BACKWARD", "FORWARD"], "日程の決め方を選択してください"),
  baseDate: requiredDate("基準日"),
  priority: enumOf(PRIORITY_LABELS, "優先度"),
  notes: optionalText(1000),
});

export const updateProductionPlanSchema = versionedInput(productionPlanSchema);
export const fromStockSchema = idInput.extend({ fromStock: z.boolean() });

export type ProductionPlanFormValues = z.input<typeof productionPlanSchema>;
export type ProductionPlanInput = z.output<typeof productionPlanSchema>;

const statuses = Object.keys(PRODUCTION_STATUS) as ProductionOrderStatus[];

export const productionListSchema = z.object({
  q: listParams.text,
  status: listParams.choice(["OPEN", "LATE", "ALL", ...statuses] as ["OPEN", "LATE", "ALL", ...ProductionOrderStatus[]], "OPEN"),
  dueFrom: listParams.date,
  dueTo: listParams.date,
  sort: listParams.choice(["number", "plannedStart", "dueDate"], "plannedStart"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ProductionListParams = z.output<typeof productionListSchema>;
