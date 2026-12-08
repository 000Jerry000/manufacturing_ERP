import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { listDepartments } from "@/features/departments/service";
import { EmployeeForm } from "@/features/employees/employee-form";
import { listPatternOptions } from "@/features/schedules/queries";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "社員の登録" };

export default async function NewEmployeePage() {
  await requirePermission("employees.edit");
  return (
    <>
      <PageHeader
        title="社員の登録"
        trail={[{ label: "人事・勤怠" }, { label: "社員", href: "/employees" }]}
      />
      <EmployeeForm
        departments={await listDepartments()}
        patterns={await listPatternOptions()}
        defaultValues={{
          code: "",
          name: "",
          nameKana: "",
          departmentId: "",
          position: "",
          employmentType: "REGULAR",
          hireDate: businessToday(),
          workPatternId: NOT_SELECTED,
          email: "",
          phone: "",
          notes: "",
        }}
      />
    </>
  );
}
