import type { EmployeeRow } from "@/features/employees/queries";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

export const EMPLOYEE_COLUMNS: readonly Column<EmployeeRow>[] = [
  ["社員番号", (row) => row.code],
  ["氏名", (row) => row.name],
  ["フリガナ", (row) => row.nameKana],
  ["部署", (row) => row.department.name],
  ["役職", (row) => row.position],
  ["雇用形態", (row) => EMPLOYMENT_TYPE_LABELS[row.employmentType]],
  ["いつもの勤務", (row) => row.workPattern?.name ?? ""],
  ["入社日", (row) => formatDate(row.hireDate)],
  ["退職日", (row) => (row.retirementDate ? formatDate(row.retirementDate) : "")],
  ["メールアドレス", (row) => row.email],
  ["電話番号", (row) => row.phone],
  ["備考", (row) => row.notes],
];
