import { CalendarCheck, Plus } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton } from "@/components/common/action-button";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Input } from "@/components/ui/input";
import { grantLeaveAction, grantStatutoryLeaveAction } from "@/features/attendance/actions";
import { LeaveNav } from "@/features/attendance/attendance-nav";
import { listLeaveAccounts } from "@/features/attendance/leave-queries";
import { leaveBalanceListSchema } from "@/features/attendance/schema";
import { listDepartments } from "@/features/departments/service";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import { recordFilterOptions } from "@/lib/fields";
import { businessToday, formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "有給休暇の残日数" };

const PATH = "/leaves/balances";
const slash = (isoDate: string) => isoDate.replaceAll("-", "/");

export default async function LeaveBalancesPage({ searchParams }: PageProps<"/leaves/balances">) {
  const user = await requirePermission("attendance.view");
  const params = leaveBalanceListSchema.parse(await searchParams);
  const [rows, departments] = await Promise.all([listLeaveAccounts(params), listDepartments()]);
  const canEdit = user.permissions.has("attendance.edit");

  return (
    <>
      <PageHeader
        title="有給休暇の残日数"
        description="付与した日数と、取得した日数から計算します。付与から2年で消え、期限の近いものから使います。"
        trail={[{ label: "人事・勤怠" }, { label: "休暇", href: "/leaves" }]}
        actions={
          <>
            <ExportButtons path={`${PATH}/export`} params={params} />
            {canEdit && (
              <ActionButton
                action={grantStatutoryLeaveAction}
                input={{}}
                variant="default"
                success="有給休暇を付与しました"
                dialog={{
                  title: "勤続年数による付与",
                  description:
                    "入社から6か月で10日、以後は1年ごとに最大20日までを、付与する日になった社員にまとめて付与します。パートの分は、1人ずつ日数を決めて付与してください。",
                  confirmLabel: "付与する",
                }}
              >
                <CalendarCheck />
                まとめて付与
              </ActionButton>
            )}
          </>
        }
      />
      <LeaveNav current={PATH} />
      <FilterBar pathname={PATH} state={params} keep={[]}>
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
        <FilterField id="state" label="状況">
          <FilterSelect
            id="state"
            name="state"
            defaultValue={params.state}
            options={[
              { value: "ALL", label: "すべて" },
              { value: "OBLIGATION", label: "年5日の取得が終わっていない" },
              { value: "NONE", label: "残りがない" },
            ]}
          />
        </FilterField>
      </FilterBar>
      <TableCard
        className="rounded-t-none"
        title={`${rows.length}名`}
        rows={rows}
        rowKey={(row) => row.employee.id}
        empty="条件に一致する社員はいません。"
        columns={[
          { label: "社員番号", value: (row) => row.employee.code },
          {
            label: "氏名",
            value: (row) => <PrimaryLink href={`${PATH}/${row.employee.id}`}>{row.employee.name}</PrimaryLink>,
          },
          { label: "部署", value: (row) => row.employee.department.name },
          { label: "雇用形態", value: (row) => EMPLOYMENT_TYPE_LABELS[row.employee.employmentType] },
          { label: "入社日", value: (row) => formatDate(row.employee.hireDate) },
          {
            label: "残日数",
            align: "right",
            className: "font-bold",
            value: (row) => `${row.balance.remaining}日`,
          },
          { label: "申請中", align: "right", value: (row) => (row.requestedDays > 0 ? `${row.requestedDays}日` : "–") },
          { label: "取得の予定", align: "right", value: (row) => (row.plannedDays > 0 ? `${row.plannedDays}日` : "–") },
          {
            label: "年5日の取得",
            value: ({ obligation }) =>
              obligation ? (
                <span className="inline-flex items-center gap-2 tabular-nums">
                  <StatusBadge tone={obligation.rest > 0 ? "warning" : "success"}>
                    {obligation.rest > 0 ? `あと${obligation.rest}日` : "達成"}
                  </StatusBadge>
                  <span className="text-xs text-muted-foreground">{slash(obligation.deadline)}まで</span>
                </span>
              ) : (
                "–"
              ),
          },
          {
            label: "次の付与",
            value: ({ next }) => (next ? `${slash(next.grantedOn)} ${next.days}日` : "–"),
          },
          canEdit && {
            label: "操作",
            align: "right",
            value: ({ employee }) => (
              <ActionButton
                action={grantLeaveAction}
                input={{ employeeId: employee.id }}
                size="sm"
                variant="ghost"
                success={`${employee.name}さんに有給休暇を付与しました`}
                dialog={{
                  title: `${employee.name}さんへの付与`,
                  description: "パートの付与や、入社のときの特別な付与など、日数を決めて付与します。付与日から2年間使えます。",
                  confirmLabel: "付与する",
                  fields: [
                    { name: "grantedOn", label: "付与日", type: "date", required: true, defaultValue: businessToday() },
                    { name: "days", label: "日数", type: "decimal", required: true, suffix: "日" },
                    { name: "notes", label: "備考" },
                  ],
                }}
              >
                <Plus />
                付与
              </ActionButton>
            ),
          },
        ]}
      />
    </>
  );
}
