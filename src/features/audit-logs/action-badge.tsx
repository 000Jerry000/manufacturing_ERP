import { StatusBadge, type StatusTone } from "@/components/common/status-badge";
import type { AuditAction } from "@/generated/prisma/enums";
import { AUDIT_ACTION_LABELS } from "@/lib/audit";

const TONES: Record<AuditAction, StatusTone> = {
  LOGIN: "neutral",
  LOGIN_FAILED: "danger",
  LOGOUT: "neutral",
  CREATE: "success",
  UPDATE: "info",
  DELETE: "danger",
  STATUS_CHANGE: "info",
  PERMISSION_CHANGE: "warning",
  PASSWORD_CHANGE: "neutral",
  PASSWORD_RESET: "warning",
  EXPORT: "neutral",
};

export function ActionBadge({ action }: { action: AuditAction }) {
  return <StatusBadge tone={TONES[action]}>{AUDIT_ACTION_LABELS[action]}</StatusBadge>;
}
