import type { LeaveAccount, LeaveLedgerRow, LeaveRequestRow } from "@/features/attendance/leave-queries";
import { LEAVE_REQUEST_STATUS, LEAVE_TYPE_LABELS } from "@/features/attendance/schema";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import type { Column } from "@/lib/audit";
import { formatDate, formatDateTime } from "@/lib/format";

const slash = (isoDate: string | undefined) => isoDate?.replaceAll("-", "/") ?? "";

export const LEAVE_COLUMNS: readonly Column<LeaveRequestRow>[] = [
  ["社員番号", (row) => row.employee.code],
  ["氏名", (row) => row.employee.name],
  ["部署", (row) => row.employee.department.name],
  ["区分", (row) => LEAVE_TYPE_LABELS[row.type]],
  ["開始日", (row) => formatDate(row.startDate)],
  ["終了日", (row) => formatDate(row.endDate)],
  ["日数", (row) => row.days.toString(), "number"],
  ["理由", (row) => row.reason],
  ["状態", (row) => LEAVE_REQUEST_STATUS[row.status].label],
  ["申請した人", (row) => row.requestedBy?.name ?? "システム"],
  ["申請した日時", (row) => formatDateTime(row.createdAt)],
  ["承認した人", (row) => row.approvedBy?.name ?? ""],
  ["承認した日時", (row) => (row.approvedAt ? formatDateTime(row.approvedAt) : "")],
  ["却下・取消の理由", (row) => row.rejectionReason || row.cancelReason],
];

export const LEAVE_BALANCE_COLUMNS: readonly Column<LeaveAccount>[] = [
  ["社員番号", (row) => row.employee.code],
  ["氏名", (row) => row.employee.name],
  ["部署", (row) => row.employee.department.name],
  ["雇用形態", (row) => EMPLOYMENT_TYPE_LABELS[row.employee.employmentType]],
  ["入社日", (row) => formatDate(row.employee.hireDate)],
  ["残日数", (row) => String(row.balance.remaining), "number"],
  ["申請中の日数", (row) => String(row.requestedDays), "number"],
  ["これから取る日数", (row) => String(row.plannedDays), "number"],
  ["年5日の期限", (row) => slash(row.obligation?.deadline)],
  ["期間中に取得した日数", (row) => row.obligation?.taken.toString() ?? "", "number"],
  ["取得が必要な残り日数", (row) => row.obligation?.rest.toString() ?? "", "number"],
  ["次の付与日", (row) => slash(row.next?.grantedOn)],
  ["次の付与日数", (row) => row.next?.days.toString() ?? "", "number"],
];

export const LEDGER_LABELS: Record<LeaveLedgerRow["kind"], string> = { GRANT: "付与", USE: "取得", EXPIRE: "期限切れ" };

export const LEAVE_LEDGER_COLUMNS: readonly Column<LeaveLedgerRow>[] = [
  ["日付", (row) => slash(row.date)],
  ["内容", (row) => LEDGER_LABELS[row.kind]],
  ["日数", (row) => String(row.days), "number"],
  ["残日数", (row) => String(row.balance), "number"],
  ["備考", (row) => row.notes],
];
