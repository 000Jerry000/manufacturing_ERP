import type { Metadata } from "next";
import { MonthNav } from "@/components/common/month-nav";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { ClockCard } from "@/features/attendance/clock-card";
import { RequestLeaveButton } from "@/features/attendance/leave-actions";
import { findLeaveAccount } from "@/features/attendance/leave-queries";
import { AttendanceMonthActions, AttendanceMonthBadge, AttendanceMonthView } from "@/features/attendance/month-view";
import { getMonthlyAttendance } from "@/features/attendance/queries";
import { monthParams } from "@/features/attendance/schema";
import { getCompanySetting } from "@/features/settings/service";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "自分の勤怠" };

export default async function MyAttendancePage({ searchParams }: PageProps<"/my-attendance">) {
  const user = await requireUser();
  const { month } = monthParams.parse(await searchParams);
  const [attendance, setting] = await Promise.all([
    user.employeeId ? getMonthlyAttendance(user.employeeId, month) : null,
    getCompanySetting(),
  ]);
  if (!attendance) {
    return (
      <>
        <PageHeader title="自分の勤怠" />
        <Notice>
          ログイン中の利用者に社員がひも付いていないため、勤怠を記録できません。システム管理者に設定を依頼してください。
        </Notice>
      </>
    );
  }

  const { balance } = await findLeaveAccount(attendance.employee.id);
  return (
    <>
      <PageHeader
        title="自分の勤怠"
        description={`${attendance.employee.code} ${attendance.employee.name}(${attendance.employee.department.name})`}
        badge={<AttendanceMonthBadge status={attendance.status} />}
        actions={
          <>
            <MonthNav path="/my-attendance" month={month} />
            <AttendanceMonthActions attendance={attendance} user={user} />
            <RequestLeaveButton employee={attendance.employee} remaining={balance.remaining} />
          </>
        }
      />
      <ClockCard employeeId={attendance.employee.id} />
      <AttendanceMonthView attendance={attendance} user={user} setting={setting} />
    </>
  );
}
