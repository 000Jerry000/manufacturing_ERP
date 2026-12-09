import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { closeMonthAction, reopenMonthAction } from "@/features/closing/actions";
import { listClosings, nextClosingMonth, summarizeMonth } from "@/features/closing/queries";
import { businessToday, formatDate, formatDateTime, formatYen, fromIsoDate, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { lastDayOfMonth, monthLabel } from "@/server/closing";

export const metadata: Metadata = { title: "月次締め" };

export default async function MonthlyClosingPage() {
  const { permissions } = await requirePermission("closing.view");
  const canEdit = permissions.has("closing.edit");
  const [closings, next] = await Promise.all([listClosings(), nextClosingMonth(businessToday())]);
  const summary = next ? await summarizeMonth(next) : null;
  const latest = closings[0];

  return (
    <>
      <PageHeader
        title="月次締め"
        description="締めた月の日付では、在庫の入出庫、売上、請求、入金を登録も取消もできなくなります。月の数字を確定させるときに行います。"
        trail={[{ label: "請求・入金管理" }]}
        actions={
          canEdit &&
          summary && (
            <ActionButton
              action={closeMonthAction}
              input={{ month: summary.month }}
              success={`${monthLabel(summary.month)}を締めました`}
              dialog={{
                title: `${monthLabel(summary.month)}を締める`,
                description: `${formatDate(fromIsoDate(summary.through))}までの日付の取引を、登録も取消もできないようにします。訂正が必要になったら、締めを解除できます。`,
                confirmLabel: "締める",
                fields: [{ name: "notes", label: "備考", type: "textarea" }],
              }}
            >
              <LockKeyhole />
              {monthLabel(summary.month)}を締める
            </ActionButton>
          )
        }
      />
      {latest && (
        <Notice>
          {monthLabel(toIsoDate(latest.month).slice(0, 7))}まで締めています。
          {formatDate(fromIsoDate(lastDayOfMonth(toIsoDate(latest.month).slice(0, 7))))}
          までの日付の取引は、登録も取消もできません。訂正は、今の月の日付で、返品や値引き、赤伝として登録します。
        </Notice>
      )}
      {summary ? (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <DetailCard
            title={`次に締める月: ${monthLabel(summary.month)}`}
            items={[
              ["売上(税抜)", formatYen(summary.salesAmount)],
              ["請求(税込)", formatYen(summary.invoicedAmount)],
              ["入金", formatYen(summary.receivedAmount)],
              ["在庫の入出庫", `${summary.movements.toLocaleString("ja-JP")}件`],
            ]}
          />
          <DetailCard
            title="締める前の確認"
            items={
              summary.warnings.length > 0
                ? summary.warnings.map((warning) => [
                    warning.label,
                    <RelatedLink key={warning.label} href={warning.href} allowed>
                      {warning.count.toLocaleString("ja-JP")}件
                    </RelatedLink>,
                  ])
                : [["確認", "済ませていない仕事はありません"]]
            }
          />
        </div>
      ) : (
        <Notice>先月までの月は、すべて締めています。今月は、月が終わってから締められます。</Notice>
      )}
      <TableCard
        className="mt-4"
        title="締めた月"
        rows={closings}
        rowKey={(row) => row.id}
        empty="まだ締めた月はありません。"
        columns={[
          { label: "月", value: (row) => monthLabel(toIsoDate(row.month).slice(0, 7)) },
          { label: "締めた日時", value: (row) => formatDateTime(row.closedAt) },
          { label: "締めた人", value: (row) => row.closedBy?.name ?? "システム" },
          { label: "備考", className: "whitespace-normal", value: (row) => row.notes || "–" },
          {
            label: "操作",
            value: (row) =>
              canEdit && row.id === latest?.id ? (
                <ActionButton
                  action={reopenMonthAction}
                  input={{ month: toIsoDate(row.month).slice(0, 7) }}
                  success="締めを解除しました"
                  variant="outline"
                  size="sm"
                  dialog={{
                    title: `${monthLabel(toIsoDate(row.month).slice(0, 7))}の締めを解除する`,
                    description: "その月の日付の取引を、また登録・取消できるようにします。訂正が終わったら、もう一度締めてください。",
                    confirmLabel: "解除する",
                    destructive: true,
                    fields: [{ name: "reason", label: "解除の理由", type: "textarea", required: true }],
                  }}
                >
                  <LockKeyholeOpen />
                  締めを解除
                </ActionButton>
              ) : null,
          },
        ]}
      />
    </>
  );
}
