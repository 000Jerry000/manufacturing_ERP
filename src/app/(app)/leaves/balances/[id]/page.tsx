import { Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { removeLeaveGrantAction } from "@/features/attendance/actions";
import { LEDGER_LABELS } from "@/features/attendance/leave-columns";
import { findLeaveAccountByRoute, leaveLedger } from "@/features/attendance/leave-queries";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { EMPLOYMENT_TYPE_LABELS } from "@/features/employees/schema";
import { formatDate } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "年次有給休暇管理簿" };

const slash = (isoDate: string) => isoDate.replaceAll("-", "/");
const TONES = { GRANT: "success", USE: "info", EXPIRE: "neutral" } as const;

export default async function LeaveLedgerPage({ params }: PageProps<"/leaves/balances/[id]">) {
  const user = await requirePermission("attendance.view");
  const account = await findByRouteId(params, findLeaveAccountByRoute);
  const { employee, balance, obligation, next } = account;
  const ledger = leaveLedger(account).toReversed();
  const notes = new Map(account.grants.map((row) => [row.id, row]));
  const canEdit = user.permissions.has("attendance.edit");

  return (
    <>
      <PageHeader
        title={`${employee.name}さんの有給休暇`}
        description={`${employee.code} ${employee.department.name} / ${EMPLOYMENT_TYPE_LABELS[employee.employmentType]}`}
        trail={[
          { label: "人事・勤怠" },
          { label: "休暇", href: "/leaves" },
          { label: "有給休暇の残日数", href: "/leaves/balances" },
        ]}
        actions={<ExportButtons path={`/leaves/balances/${employee.id}/export`} params={{}} />}
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="残日数と取得の状況"
          items={[
            ["残日数", <strong key="remaining">{balance.remaining}日</strong>],
            ["申請中の日数", `${account.requestedDays}日`],
            ["これから取る日数", `${account.plannedDays}日`],
            ["入社日", formatDate(employee.hireDate)],
            [
              "年5日の取得",
              obligation &&
                `${slash(obligation.from)}〜${slash(obligation.deadline)}に${obligation.taken}日取得${
                  obligation.rest > 0 ? `(あと${obligation.rest}日必要)` : "(達成)"
                }`,
            ],
            ["次の付与", next && `${slash(next.grantedOn)}に${next.days}日`],
            [
              "勤怠",
              <RelatedLink key="attendance" href={`/attendance/${employee.id}`} allowed>
                勤怠の記録を開く
              </RelatedLink>,
            ],
          ]}
        />
        <TableCard
          title="付与した有給休暇"
          rows={balance.grants.toReversed()}
          rowKey={(row) => row.id}
          empty="付与した有給休暇はありません。"
          columns={[
            {
              label: "付与日",
              value: (row) => (
                <>
                  {slash(row.grantedOn)}
                  <span className="block text-xs text-muted-foreground">{slash(row.expiresOn)}まで有効</span>
                </>
              ),
            },
            { label: "付与", align: "right", value: (row) => `${row.days}日` },
            { label: "使用", align: "right", value: (row) => `${row.used}日` },
            {
              label: "残り",
              align: "right",
              value: (row) => (row.isExpired ? <StatusBadge tone="neutral">期限切れ</StatusBadge> : `${row.remaining}日`),
            },
            {
              label: "備考",
              className: "whitespace-normal",
              value: (row) => (
                <>
                  {notes.get(row.id)?.notes || "–"}
                  <span className="block text-xs text-muted-foreground">{notes.get(row.id)?.createdBy}</span>
                </>
              ),
            },
            canEdit && {
              label: "操作",
              align: "right",
              value: (row) =>
                row.used === 0 &&
                !row.isExpired && (
                  <ActionButton
                    action={removeLeaveGrantAction}
                    input={{ id: row.id }}
                    size="sm"
                    variant="ghost"
                    success="付与を取り消しました"
                    dialog={{
                      title: "付与を取り消しますか?",
                      description: `${slash(row.grantedOn)}に付与した${row.days}日を取り消します。`,
                      confirmLabel: "取り消す",
                      destructive: true,
                    }}
                  >
                    <Trash2 />
                    取消
                  </ActionButton>
                ),
            },
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title="年次有給休暇管理簿"
        aside={<span className="text-xs text-muted-foreground">新しい順。承認された、これから取る休暇も含みます</span>}
        rows={ledger}
        rowKey={(row) => row.id}
        empty="記録はありません。"
        columns={[
          { label: "日付", value: (row) => slash(row.date) },
          { label: "内容", value: (row) => <StatusBadge tone={TONES[row.kind]}>{LEDGER_LABELS[row.kind]}</StatusBadge> },
          { label: "日数", align: "right", value: (row) => `${row.days > 0 ? "+" : ""}${row.days}日` },
          { label: "残日数", align: "right", value: (row) => `${row.balance}日` },
          { label: "備考", value: (row) => row.notes || "–" },
        ]}
      />
      <DocumentHistory targets={[{ entityType: "leaveGrant", ids: [employee.id] }]} />
    </>
  );
}
