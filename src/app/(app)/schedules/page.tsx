import type { Metadata } from "next";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { MonthNav } from "@/components/common/month-nav";
import { PageHeader } from "@/components/common/page-header";
import { Input } from "@/components/ui/input";
import { listDepartments } from "@/features/departments/service";
import { listPatternOptions, listSchedules } from "@/features/schedules/queries";
import { hoursText } from "@/features/schedules/schedule";
import { ScheduleGrid, SetShiftsButton } from "@/features/schedules/schedule-grid";
import { ScheduleNav } from "@/features/schedules/schedule-nav";
import { scheduleListSchema } from "@/features/schedules/schema";
import { getCompanySetting } from "@/features/settings/service";
import { recordFilterOptions } from "@/lib/fields";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "勤務予定" };

export default async function SchedulesPage({ searchParams }: PageProps<"/schedules">) {
  const user = await requirePermission("attendance.view");
  const params = scheduleListSchema.parse(await searchParams);
  const [{ rows, dates, calendar }, departments, patterns, setting] = await Promise.all([
    listSchedules(params),
    listDepartments(),
    listPatternOptions(),
    getCompanySetting(),
  ]);
  const canEdit = user.permissions.has("attendance.edit");
  const today = businessToday();
  const companyHours = { startTime: setting.workStartTime, endTime: setting.workEndTime, breakMinutes: setting.breakMinutes };

  return (
    <>
      <PageHeader
        title="勤務予定"
        description="社員ごとの出勤日と勤務時間です。遅刻・早退・時間外と、休暇の日数は、この予定で計算します。"
        trail={[{ label: "人事・勤怠" }]}
        actions={
          <>
            <MonthNav path="/schedules" month={params.month} params={params} />
            <ExportButtons path="/schedules/export" params={params} />
            {canEdit && (
              <SetShiftsButton
                targets={[
                  ...departments.map((row) => ({ value: `D:${row.id}`, label: `${row.name}(全員)` })),
                  ...rows.map((row) => ({ value: row.id, label: `${row.code} ${row.name}` })),
                ]}
                patterns={patterns}
                defaultDate={params.month === today.slice(0, 7) ? today : dates[0]!}
              />
            )}
          </>
        }
      />
      <ScheduleNav current="/schedules" />
      <FilterBar pathname="/schedules" state={params} keep={["month"]}>
        <FilterField id="q" label="社員番号・氏名">
          <Input id="q" name="q" defaultValue={params.q} className="w-56" />
        </FilterField>
        <FilterField id="department" label="部署">
          <FilterSelect
            id="department"
            name="department"
            defaultValue={params.department}
            options={recordFilterOptions(departments)}
          />
        </FilterField>
      </FilterBar>
      <ScheduleGrid rows={rows} dates={dates} calendar={calendar} patterns={patterns} today={today} canEdit={canEdit} />
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <li>○ 会社の所定の勤務時間({hoursText(companyHours)})</li>
        {patterns.map((row) => (
          <li key={row.id}>
            {row.name.slice(0, 1)} {row.name}({hoursText(row)})
          </li>
        ))}
        <li>休 休み</li>
        <li>– 勤務時間の定めなし</li>
        <li>有・半・特 承認された休暇</li>
        <li>青の太字は、日ごとに登録した予定</li>
      </ul>
    </>
  );
}
