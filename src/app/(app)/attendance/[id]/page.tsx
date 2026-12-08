import type { Metadata } from "next";
import { RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { MonthNav } from "@/components/common/month-nav";
import { PageHeader } from "@/components/common/page-header";
import { RequestLeaveButton } from "@/features/attendance/leave-actions";
import { AttendanceMonthActions, AttendanceMonthBadge, AttendanceMonthView } from "@/features/attendance/month-view";
import { getMonthlyAttendance } from "@/features/attendance/queries";
import { monthParams } from "@/features/attendance/schema";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import { getCompanySetting } from "@/features/settings/service";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "社員の勤怠" };

export default async function EmployeeAttendancePage({ params, searchParams }: PageProps<"/attendance/[id]">) {
  const user = await requirePermission("attendance.view");
  const { month } = monthParams.parse(await searchParams);
  const [attendance, setting] = await Promise.all([
    findByRouteId(params, (id) => getMonthlyAttendance(id, month)),
    getCompanySetting(),
  ]);
  const { employee } = attendance;
  const path = `/attendance/${employee.id}`;

  return (
    <>
      <PageHeader
        title={`${employee.name}さんの勤怠`}
        description={
          <>
            <RelatedLink href={`/employees/${employee.id}`} allowed={user.permissions.has("employees.view")}>
              {employee.code}
            </RelatedLink>{" "}
            {employee.department.name} / {EMPLOYMENT_TYPE_LABELS[employee.employmentType]}
          </>
        }
        badge={<AttendanceMonthBadge status={attendance.status} />}
        trail={[{ label: "人事・勤怠" }, { label: "勤怠", href: `/attendance?month=${month}` }]}
        actions={
          <>
            <MonthNav path={path} month={month} />
            <ExportButtons path={`${path}/export`} params={{ month }} />
            {user.permissions.has("attendance.edit") && !employee.retirementDate && (
              <RequestLeaveButton employee={employee} isProxy />
            )}
            <AttendanceMonthActions attendance={attendance} user={user} />
          </>
        }
      />
      <AttendanceMonthView attendance={attendance} user={user} setting={setting} />
    </>
  );
}
