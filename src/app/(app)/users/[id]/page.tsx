import type { Metadata } from "next";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActivityList } from "@/features/audit-logs/activity-list";
import { listUserHistory } from "@/features/audit-logs/queries";
import { getUserDetail } from "@/features/users/queries";
import { UserActions } from "@/features/users/user-actions";
import { UserStatus } from "@/features/users/user-status";
import { formatDateTime } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "利用者の詳細" };

const HISTORY_LIMIT = 10;

export default async function UserDetailPage({ params }: PageProps<"/users/[id]">) {
  const viewer = await requirePermission("users.view");
  const user = await findByRouteId(params, getUserDetail);
  const history = viewer.permissions.has("auditLogs.view")
    ? await listUserHistory(user.id, HISTORY_LIMIT)
    : null;

  const details = [
    ["フリガナ", user.nameKana],
    ["ログインID", user.email],
    [
      "社員",
      user.employee && (
        <RelatedLink
          key="employee"
          href={`/employees/${user.employee.id}`}
          allowed={viewer.permissions.has("employees.view")}
        >
          {user.employee.code} {user.employee.name}({user.employee.department.name})
        </RelatedLink>
      ),
    ],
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
        <DetailCard title="登録内容" aside={<UserStatus {...user} />} items={details} />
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
