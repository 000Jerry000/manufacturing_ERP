import { StatusBadge } from "@/components/common/status-badge";
import { INSPECTION_STATUS } from "@/features/inspections/schema";
import type { InspectionStatus } from "@/generated/prisma/enums";

export function InspectionStatusBadge({ status }: { status: InspectionStatus }) {
  const { label, tone } = INSPECTION_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
