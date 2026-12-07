import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActivityList } from "@/features/audit-logs/activity-list";
import { listUserHistory } from "@/features/audit-logs/queries";
import { getUserDetail } from "@/features/users/queries";
import { UserActions } from "@/features/users/user-actions";
import { UserStatus } from "@/features/users/user-status";
import { formatDateTime } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者の詳細" };

const HISTORY_LIMIT = 10;

export default async function UserDetailPage({ params }: PageProps<"/users/[id]">) {
  const viewer = await requirePermission("users.view");
  const { id } = await params;
  const user = z.uuid().safeParse(id).success ? await getUserDetail(id) : null;
  if (!user) notFound();
  const history = viewer.permissions.has("auditLogs.view")
    ? await listUserHistory(user.id, HISTORY_LIMIT)
    : null;

  const details = [
    ["フリガナ", user.nameKana],
    ["ログインID", user.email],
    ["ロール", user.roles.map(({ role }) => role.name).join("、")],
    ["最終ログイン", user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "未ログイン"],
    ["登録日時", formatDateTime(user.createdAt)],
  ] as const;

  return (
    <>
      <PageHeader
        title={user.name}
        trail={[{ label: "システム管理" }, { label: "利用者", href: "/users" }]}
        actions={
          viewer.permissions.has("users.edit") && (
            <UserActions
              userId={user.id}
              name={user.name}
              isActive={user.isActive}
              isSelf={user.id === viewer.id}
            />
          )
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex items-center justify-between">
            <CardTitle>登録内容</CardTitle>
            <UserStatus {...user} />
          </CardHeader>
          <CardContent>
            <dl className="divide-y text-sm">
              {details.map(([label, value]) => (
                <div key={label} className="grid grid-cols-[8rem_1fr] py-2.5 first:pt-0 last:pb-0">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        {history && (
          <Card>
            <CardHeader>
              <CardTitle>この利用者に関する操作(直近{HISTORY_LIMIT}件)</CardTitle>
            </CardHeader>
            <CardContent>
              <ActivityList activities={history} />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
