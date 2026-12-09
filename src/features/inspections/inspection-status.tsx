import { StatusBadge } from "@/components/common/status-badge";
import { INSPECTION_RESULT, INSPECTION_STATUS } from "@/features/inspections/schema";
import type { InspectionResult, InspectionStatus } from "@/generated/prisma/enums";

export function InspectionStatusBadge({ status }: { status: InspectionStatus }) {
  const { label, tone } = INSPECTION_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

export function InspectionResultBadge({ result }: { result: InspectionResult }) {
  const { label, tone } = INSPECTION_RESULT[result];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
