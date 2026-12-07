import { StatusBadge } from "@/components/common/status-badge";
import { OPERATION_STATUS, PRIORITY_LABELS, PRODUCTION_STATUS } from "@/features/production/schema";
import type { OperationStatus, ProductionOrderStatus, ProductionPriority } from "@/generated/prisma/enums";

export function ProductionStatusBadge({ status }: { status: ProductionOrderStatus }) {
  const { label, tone } = PRODUCTION_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

/** 通常の優先度は表示しない */
export function PriorityBadge({ priority }: { priority: ProductionPriority }) {
  if (priority === "NORMAL") return null;
  return <StatusBadge tone={priority === "URGENT" ? "danger" : "warning"}>{PRIORITY_LABELS[priority]}</StatusBadge>;
}

export function OperationStatusBadge({ status }: { status: OperationStatus }) {
  const { label, tone } = OPERATION_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
