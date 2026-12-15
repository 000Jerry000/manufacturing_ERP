import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import { type StepInput, processStepsSchema } from "@/features/process-steps/schema";
import type { OperationStatus, ProductionOrderStatus, ProductionPriority } from "@/generated/prisma/enums";
import {
  enumOf,
  idInput,
  optionalId,
  optionalText,
  positiveDecimal,
  requiredDate,
  requiredId,
  selectableId,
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

/** 計画に使う部材の、在庫と入荷の見通し */
export const AVAILABILITY = {
  STOCK: { label: "在庫で足りる", tone: "success" },
  INCOMING: { label: "入荷を待つ", tone: "info" },
  LATE: { label: "入荷が間に合わない", tone: "warning" },
  SHORT: { label: "不足", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type AvailabilityStatus = keyof typeof AVAILABILITY;

/** 工程ごとの作業指示番号。製造番号に、工程の順を 2 桁で添える(MO2612-0001-03) */
export const workOrderNumber = (productionNumber: string, sequence: number) =>
  `${productionNumber}-${String(sequence).padStart(2, "0")}`;

export const SCHEDULE_LABELS = {
  BACKWARD: "完了予定日から逆算する",
  FORWARD: "開始予定日から順に割り付ける",
} as const;

const planFields = {
  itemId: requiredId("製品"),
  salesOrderLineId: optionalId,
  quantity: positiveDecimal({ label: "数量", integerDigits: 11, scale: 3 }),
  dueDate: requiredDate("完成が必要な日"),
  schedule: z.enum(["BACKWARD", "FORWARD"], "日程の決め方を選択してください"),
  baseDate: requiredDate("基準日"),
  priority: enumOf(PRIORITY_LABELS, "優先度"),
  /** 製造を担当する部署と責任者 */
  departmentId: selectableId,
  managerId: optionalId,
  notes: optionalText(1000),
};

/** 製品に登録した工程で作る、生産計画 */
export const productionPlanSchema = z.object(planFields);

/** 見積の工程などから、工程を直接入力して作る指示書 */
export const instructionSchema = z.object({
  ...planFields,
  steps: processStepsSchema.min(1, "工程を1つ以上入力してください"),
});

export const createInstructionSchema = z.object({ values: instructionSchema, release: z.boolean() });
export const updateInstructionSchema = versionedInput(instructionSchema);
export const orderInstructionsSchema = idInput.extend({ release: z.boolean() });

export type InstructionFormValues = z.input<typeof instructionSchema>;

/** 発行したあとも変えられる、担当と作業の注意点 */
export const assignmentSchema = z.object({
  departmentId: selectableId,
  managerId: optionalId,
  priority: enumOf(PRIORITY_LABELS, "優先度"),
  notes: optionalText(1000),
  operations: z
    .array(z.object({ operationId: z.uuid(), assigneeId: optionalId, notes: optionalText(200) }))
    .max(50),
});

export const updateAssignmentSchema = versionedInput(assignmentSchema);
export type AssignmentFormValues = z.input<typeof assignmentSchema>;
export type AssignmentInput = z.output<typeof assignmentSchema>;

export const updateProductionPlanSchema = versionedInput(productionPlanSchema);
export const fromStockSchema = idInput.extend({ fromStock: z.boolean() });

export type ProductionPlanFormValues = z.input<typeof productionPlanSchema>;
/** steps を省略した計画では、製品に登録した工程を使う */
/**
 * 受注の明細から、製造を手配する画面。見積で工程を計算した明細と、在庫と連動しない受注では、工程の入った指示書を
 * 直接作る。それ以外は、製品に登録した部品構成と工程順序から計画する。
 */
export const arrangementOf = (lineId: string, isDirect: boolean) =>
  isDirect
    ? ({ href: `/production-orders/new?line=${lineId}`, label: "指示書を作成" } as const)
    : ({ href: `/production-plans/new?line=${lineId}`, label: "生産を計画" } as const);

export type ProductionPlanInput = z.output<typeof productionPlanSchema> & { steps?: StepInput[] };

const statuses = Object.keys(PRODUCTION_STATUS) as ProductionOrderStatus[];

export const productionListSchema = z.object({
  q: listParams.text,
  department: listParams.id,
  priority: listParams.choice(["ALL", "NORMAL", "HIGH", "URGENT"], "ALL"),
  status: listParams.choice(["OPEN", "LATE", "ALL", ...statuses] as ["OPEN", "LATE", "ALL", ...ProductionOrderStatus[]], "OPEN"),
  dueFrom: listParams.date,
  dueTo: listParams.date,
  sort: listParams.choice(["number", "plannedStart", "dueDate"], "plannedStart"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type ProductionListParams = z.output<typeof productionListSchema>;
