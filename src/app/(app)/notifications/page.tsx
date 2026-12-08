import { CheckCheck, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { PrimaryLink } from "@/components/common/data-list";
import { DataTable } from "@/components/common/data-table";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterBar, FilterField, Pagination } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { markNotificationsReadAction } from "@/features/notifications/actions";
import { NOTIFICATION_CATEGORIES, notificationListSchema } from "@/features/notifications/schema";
import { listNotifications } from "@/features/notifications/service";
import { formatDateTime } from "@/lib/format";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "通知" };

const PATH = "/notifications";

/** 自分に届いた通知だけを表示する */
export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const user = await requireUser();
  const params = notificationListSchema.parse(await searchParams);
  const { total, rows } = await listNotifications(user.id, params);

  return (
    <>
      <PageHeader
        title="通知"
        description="自分に届いた通知です。件名を選ぶと、関係する画面を開けます。"
        trail={[]}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/notifications/settings">
                <Settings2 />
                通知の設定
              </Link>
            </Button>
            <ActionButton action={markNotificationsReadAction} input={{}} success="すべて既読にしました">
              <CheckCheck />
              すべて既読にする
            </ActionButton>
          </>
        }
      />
      <FilterBar pathname={PATH} state={params} keep={["size"]}>
        <FilterField id="q" label="件名・内容">
          <Input id="q" name="q" defaultValue={params.q} maxLength={100} className="w-64" />
        </FilterField>
        <FilterField id="category" label="種類">
          <FilterSelect
            id="category"
            name="category"
            defaultValue={params.category}
            options={[
              { value: "ALL", label: "すべて" },
              ...Object.entries(NOTIFICATION_CATEGORIES).map(([value, { label }]) => ({ value, label })),
            ]}
          />
        </FilterField>
        <FilterField id="status" label="状態">
          <FilterSelect
            id="status"
            name="status"
            defaultValue={params.status}
            options={[
              { value: "ALL", label: "すべて" },
              { value: "UNREAD", label: "未読" },
              { value: "READ", label: "既読" },
            ]}
          />
        </FilterField>
      </FilterBar>
      <div className="rounded-b-lg border bg-card">
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          empty="条件に一致する通知はありません。"
          columns={[
            {
              label: "状態",
              value: (row) => <StatusBadge tone={row.readAt ? "neutral" : "info"}>{row.readAt ? "既読" : "未読"}</StatusBadge>,
            },
            { label: "届いた日時", className: "tabular-nums", value: (row) => formatDateTime(row.createdAt) },
            { label: "種類", value: (row) => NOTIFICATION_CATEGORIES[row.category].label },
            {
              label: "件名",
              value: (row) => (row.href ? <PrimaryLink href={row.href}>{row.title}</PrimaryLink> : row.title),
            },
            { label: "内容", className: "min-w-64 whitespace-normal", value: (row) => row.body || "–" },
            {
              label: "操作",
              align: "right",
              value: (row) =>
                !row.readAt && (
                  <ActionButton
                    action={markNotificationsReadAction}
                    input={{ ids: [row.id] }}
                    size="sm"
                    success="既読にしました"
                  >
                    既読にする
                  </ActionButton>
                ),
            },
          ]}
        />
        <Pagination pathname={PATH} state={params} total={total} />
      </div>
    </>
  );
}
