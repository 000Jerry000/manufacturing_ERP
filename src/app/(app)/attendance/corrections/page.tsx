import { Check } from "lucide-react";
import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { approveCorrectionsAction } from "@/features/attendance/actions";
import { AttendanceNav } from "@/features/attendance/attendance-nav";
import { clockTime, correctionAfter, correctionBefore } from "@/features/attendance/columns";
import { CorrectDayButton, CorrectionBadge, CorrectionDecision, canApproveCorrection } from "@/features/attendance/correction-actions";
import { listCorrections, listMissingDays, listPendingCorrections } from "@/features/attendance/queries";
import { CORRECTION_STATUS, correctionListSchema } from "@/features/attendance/schema";
import { listDepartments } from "@/features/departments/service";
import { hoursText } from "@/features/schedules/schedule";
import { getCompanySetting } from "@/features/settings/service";
import { recordFilterOptions, statusFilterOptions } from "@/lib/fields";
import { formatDate, formatDateTime, toIsoDate } from "@/lib/format";
import { weekdayLabel } from "@/lib/work-calendar";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "勤怠の修正" };

const PATH = "/attendance/corrections";
/** 運用を始めた月などは打刻もれが数百件になるため、一度に並べる数を抑える。直した分だけ、次の日が現れる */
const MISSING_LIMIT = 30;

export default async function AttendanceCorrectionsPage({ searchParams }: PageProps<"/attendance/corrections">) {
  const user = await requirePermission("attendance.view");
  const params = correctionListSchema.parse(await searchParams);
  const [{ total, rows }, pending, missing, departments, setting] = await Promise.all([
    listCorrections(params),
    listPendingCorrections(),
    listMissingDays({ q: params.q, department: params.department }),
    listDepartments(),
    getCompanySetting(),
  ]);
  const canEdit = user.permissions.has("attendance.edit");
  const standardHours = {
    startTime: setting.workStartTime,
    endTime: setting.workEndTime,
    breakMinutes: setting.breakMinutes,
  };

  return (
    <DataList
      title="勤怠の修正"
      description="社員からの修正の申請を承認し、打刻もれを直します。修正前後の内容と理由は、すべて履歴に残ります。"
      trail={[{ label: "勤怠", href: "/attendance" }]}
      path={PATH}
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.employee.name} ${formatDate(row.workDate)}`}
      bulkActions={[
        {
          label: "承認",
          icon: <Check />,
          action: approveCorrectionsAction,
          description: "申請した内容で勤怠の記録を直し、申請した人に通知します。",
          target: (row) => (canApproveCorrection(row, user) ? { id: row.id, version: row.version } : null),
        },
      ]}
      empty="条件に一致する修正はありません。"
      filters={[
        { type: "text", name: "q", label: "社員番号・氏名" },
        { type: "select", name: "department", label: "部署", options: recordFilterOptions(departments) },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(CORRECTION_STATUS) },
        { type: "date", name: "from", label: "対象の日(から)" },
        { type: "date", name: "to", label: "対象の日(まで)" },
      ]}
      columns={[
        {
          label: "対象の日",
          sortKey: "workDate",
          value: (row) => (
            <PrimaryLink href={`/attendance/${row.employee.id}?month=${toIsoDate(row.workDate).slice(0, 7)}`}>
              {formatDate(row.workDate)}
            </PrimaryLink>
          ),
        },
        { label: "社員", value: (row) => row.employee.name },
        { label: "状態", value: (row) => <CorrectionBadge status={row.status} /> },
        { label: "部署", value: (row) => row.employee.department.name },
        { label: "修正前", value: correctionBefore },
        { label: "修正後", value: correctionAfter },
        {
          label: "理由",
          className: "min-w-44 max-w-72 whitespace-normal",
          value: (row) => (
            <>
              {row.reason}
              {row.rejectionReason && (
                <span className="block text-xs text-destructive">却下の理由: {row.rejectionReason}</span>
              )}
            </>
          ),
        },
        {
          label: "申請・修正",
          sortKey: "createdAt",
          value: (row) => (
            <>
              {row.requestedBy?.name ?? "システム"}
              <span className="block text-xs text-muted-foreground tabular-nums">{formatDateTime(row.createdAt)}</span>
            </>
          ),
        },
        {
          label: "承認・却下",
          value: (row) =>
            row.decidedAt ? (
              <>
                {row.decidedBy?.name ?? "システム"}
                <span className="block text-xs text-muted-foreground tabular-nums">{formatDateTime(row.decidedAt)}</span>
              </>
            ) : (
              "–"
            ),
        },
      ]}
    >
      <AttendanceNav current={PATH} />
      <TableCard
        className="mb-4"
        title={`承認待ちの申請(${pending.length}件)`}
        rows={pending}
        rowKey={(row) => row.id}
        empty="承認を待っている申請はありません。"
        columns={[
          { label: "対象の日", value: (row) => `${formatDate(row.workDate)}(${weekdayLabel(toIsoDate(row.workDate))})` },
          { label: "社員", value: (row) => row.employee.name },
          { label: "部署", value: (row) => row.employee.department.name },
          { label: "修正前", value: correctionBefore },
          { label: "修正後", className: "font-bold", value: correctionAfter },
          { label: "理由", className: "min-w-48 whitespace-normal", value: (row) => row.reason },
          { label: "申請した日時", value: (row) => formatDateTime(row.createdAt) },
          { label: "操作", align: "action", value: (row) => <CorrectionDecision row={row} user={user} /> },
        ]}
      />
      <TableCard
        className="mb-4"
        title={`打刻もれ(${missing.length}件)`}
        aside={
          <span className="text-xs text-muted-foreground">
            先月と今月の、昨日までの勤務日
            {missing.length > MISSING_LIMIT && `。古いものから${MISSING_LIMIT}件を表示しています。社員や部署で絞り込めます`}
          </span>
        }
        rows={missing.slice(0, MISSING_LIMIT)}
        rowKey={(row) => `${row.employee.id}-${row.date}`}
        empty="打刻もれはありません。"
        columns={[
          { label: "対象の日", value: (row) => `${row.date.replaceAll("-", "/")}(${weekdayLabel(row.date)})` },
          { label: "社員番号", value: (row) => row.employee.code },
          {
            label: "社員",
            value: (row) => (
              <PrimaryLink href={`/attendance/${row.employee.id}?month=${row.date.slice(0, 7)}`}>
                {row.employee.name}
              </PrimaryLink>
            ),
          },
          { label: "部署", value: (row) => row.employee.department.name },
          { label: "予定", value: ({ schedule }) => (schedule.hours ? hoursText(schedule.hours) : "–") },
          {
            label: "記録",
            value: ({ date, record }) =>
              record?.clockInAt ? `${clockTime(date, record.clockInAt)} 出勤、退勤の記録なし` : "出勤と退勤の記録なし",
          },
          canEdit && {
            label: "操作",
            align: "action",
            value: (row) =>
              (user.isAdmin || row.employee.id !== user.employeeId) && (
                <CorrectDayButton employee={row.employee} day={row} standardHours={standardHours} isDirect />
              ),
          },
        ]}
      />
    </DataList>
  );
}
