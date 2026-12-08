import type { Metadata } from "next";
import { PageHeader } from "@/components/common/page-header";
import { listDepartments } from "@/features/departments/service";
import { EmployeeForm } from "@/features/employees/employee-form";
import { getEmployee } from "@/features/employees/queries";
import { listPatternOptions } from "@/features/schedules/queries";
import { NOT_SELECTED } from "@/lib/fields";
import { toIsoDate } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "社員の編集" };

export default async function EditEmployeePage({ params }: PageProps<"/employees/[id]/edit">) {
  await requirePermission("employees.edit");
  const employee = await findByRouteId(params, getEmployee);
  return (
    <>
      <PageHeader
        title="社員の編集"
        trail={[
          { label: "人事・勤怠" },
          { label: "社員", href: "/employees" },
          { label: employee.name, href: `/employees/${employee.id}` },
        ]}
      />
      <EmployeeForm
        editing={{ id: employee.id, version: employee.version }}
        departments={await listDepartments()}
        patterns={await listPatternOptions(employee.workPatternId)}
        defaultValues={{
          code: employee.code,
          name: employee.name,
          nameKana: employee.nameKana,
          departmentId: employee.departmentId,
          position: employee.position,
          employmentType: employee.employmentType,
          hireDate: toIsoDate(employee.hireDate),
          workPatternId: employee.workPatternId ?? NOT_SELECTED,
          email: employee.email,
          phone: employee.phone,
          notes: employee.notes,
        }}
      />
    </>
  );
}
