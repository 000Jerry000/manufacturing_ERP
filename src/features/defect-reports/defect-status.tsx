import { StatusBadge } from "@/components/common/status-badge";
import { ACTION_STATUS, DEFECT_REPORT_STATUS } from "@/features/defect-reports/schema";
import type { CorrectiveActionStatus, DefectReportStatus } from "@/generated/prisma/enums";

export function DefectReportStatusBadge({ status }: { status: DefectReportStatus }) {
  const { label, tone } = DEFECT_REPORT_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

/** 期限を過ぎた対策は、状態の代わりに超過を示す */
export function ActionStatusBadge({ status, overdue = false }: { status: CorrectiveActionStatus; overdue?: boolean }) {
  const { label, tone } = ACTION_STATUS[status];
  return overdue ? <StatusBadge tone="danger">期限超過</StatusBadge> : <StatusBadge tone={tone}>{label}</StatusBadge>;
}
