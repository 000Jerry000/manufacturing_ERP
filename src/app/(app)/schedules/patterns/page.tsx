import { Ban, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton, type ActionField } from "@/components/common/action-button";
import { ActiveBadge } from "@/components/common/active-badge";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import {
  createPatternAction,
  removePatternAction,
  setPatternActiveAction,
  updatePatternAction,
} from "@/features/schedules/actions";
import { type WorkPatternRow, listWorkPatterns } from "@/features/schedules/queries";
import { hoursText, scheduledMinutes } from "@/features/schedules/schedule";
import { ScheduleNav } from "@/features/schedules/schedule-nav";
import { formatMinutes } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "勤務パターン" };

const fieldsOf = (row?: WorkPatternRow): ActionField[] => [
  ...(row ? [] : [{ name: "code", label: "コード", required: true, hint: "英数字で入力します。登録後は変更できません" }]),
  { name: "name", label: "名前", required: true, defaultValue: row?.name, hint: "勤務予定では、1文字目を表示します" },
  { name: "startTime", label: "始業", type: "time", required: true, defaultValue: row?.startTime },
  {
    name: "endTime",
    label: "終業",
    type: "time",
    required: true,
    defaultValue: row?.endTime,
    hint: "始業より早い時刻は、翌日とみなします",
  },
  { name: "breakMinutes", label: "休憩", type: "decimal", required: true, suffix: "分", defaultValue: String(row?.breakMinutes ?? 60) },
  { name: "sortOrder", label: "表示順", type: "decimal", required: true, defaultValue: String(row?.sortOrder ?? 100) },
];

export default async function WorkPatternsPage() {
  const user = await requirePermission("attendance.view");
  const rows = await listWorkPatterns();
  const canEdit = user.permissions.has("attendance.edit");

  return (
    <>
      <PageHeader
        title="勤務パターン"
        description="早番や遅番など、勤務時間の型です。社員のいつもの勤務と、日ごとの予定で選びます。"
        trail={[{ label: "人事・勤怠" }, { label: "勤務予定", href: "/schedules" }]}
        actions={
          <>
            <ExportButtons path="/schedules/patterns/export" params={{}} />
            {canEdit && (
              <ActionButton
                action={createPatternAction}
                input={{}}
                variant="default"
                success="勤務パターンを登録しました"
                dialog={{ title: "勤務パターンの登録", confirmLabel: "登録する", fields: fieldsOf() }}
              >
                <Plus />
                勤務パターンを登録
              </ActionButton>
            )}
          </>
        }
      />
      <ScheduleNav current="/schedules/patterns" />
      <TableCard
        title={`${rows.length}件`}
        rows={rows}
        rowKey={(row) => row.id}
        empty="勤務パターンが登録されていません。登録するまでは、全員が会社の所定の勤務時間になります。"
        columns={[
          { label: "コード", value: (row) => row.code },
          { label: "名前", className: "font-medium", value: (row) => row.name },
          { label: "勤務時間", className: "tabular-nums", value: hoursText },
          { label: "休憩", align: "right", value: (row) => `${row.breakMinutes}分` },
          { label: "実働", align: "right", value: (row) => formatMinutes(scheduledMinutes(row)) },
          { label: "いつもの勤務", align: "right", value: (row) => `${row._count.employees}名` },
          { label: "登録した予定", align: "right", value: (row) => `${row._count.shifts}日` },
          {
            label: "状態",
            value: (row) => <ActiveBadge isActive={row.isActive} activeLabel="使用中" inactiveLabel="使用停止" />,
          },
          canEdit && {
            label: "操作",
            align: "right",
            value: (row) => (
              <span className="inline-flex gap-1.5">
                {row._count.employees === 0 && (
                  <ActionButton
                    action={setPatternActiveAction}
                    input={{ id: row.id, isActive: !row.isActive }}
                    size="sm"
                    success={row.isActive ? "使用停止にしました" : "再開しました"}
                  >
                    {row.isActive ? <Ban /> : <RotateCcw />}
                    {row.isActive ? "停止" : "再開"}
                  </ActionButton>
                )}
                {row._count.employees + row._count.shifts === 0 && (
                  <ActionButton
                    action={removePatternAction}
                    input={{ id: row.id }}
                    size="sm"
                    success="勤務パターンを削除しました"
                    dialog={{
                      title: `勤務パターン「${row.name}」を削除しますか?`,
                      description: "元に戻すことはできません。",
                      confirmLabel: "削除する",
                      destructive: true,
                    }}
                  >
                    <Trash2 />
                    削除
                  </ActionButton>
                )}
                <ActionButton
                  action={updatePatternAction}
                  input={{ id: row.id, version: row.version }}
                  size="sm"
                  success="勤務パターンを変更しました"
                  dialog={{
                    title: "勤務パターンの変更",
                    description: "時刻を変えると、承認していない月の遅刻や早退も、新しい時刻で計算し直します。",
                    confirmLabel: "変更を保存",
                    fields: fieldsOf(row),
                  }}
                >
                  <Pencil />
                  変更
                </ActionButton>
              </span>
            ),
          },
        ]}
      />
    </>
  );
}
