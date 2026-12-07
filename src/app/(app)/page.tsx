import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActivityList } from "@/features/audit-logs/activity-list";
import { listRecentAuditLogs } from "@/features/audit-logs/queries";
import { formatLongDate } from "@/lib/format";
import { visibleNavigation } from "@/lib/navigation";
import { requireUser } from "@/server/auth/session";

const RECENT_ACTIVITY_LIMIT = 8;

export default async function HomePage() {
  const user = await requireUser();
  const groups = visibleNavigation(user.permissions)
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.upcoming) }))
    .filter((group) => group.items.length > 0);
  const activities = user.permissions.has("auditLogs.view")
    ? await listRecentAuditLogs(RECENT_ACTIVITY_LIMIT)
    : null;

  return (
    <>
      <div className="mb-5">
        <p className="text-sm text-muted-foreground">{formatLongDate(new Date())}</p>
        <h1 className="mt-1 text-xl font-bold">{user.name} さん、お疲れさまです</h1>
        <p className="mt-1 text-sm text-muted-foreground">ロール: {user.roleNames.join("、")}</p>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>利用できる画面</CardTitle>
          </CardHeader>
          <CardContent>
            {groups.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                担当業務の画面は準備中です。公開されると、ここと左のメニューから利用できます。
              </p>
            ) : (
              <dl className="space-y-4">
                {groups.map((group) => (
                  <div key={group.key}>
                    <dt className="mb-2 text-xs text-muted-foreground">{group.label}</dt>
                    <dd className="grid gap-2 sm:grid-cols-2">
                      {group.items.map((item) => (
                        <Link
                          key={item.href}
                          href={item.href}
                          className="rounded-md border px-3 py-2.5 text-sm font-medium text-primary transition-colors hover:border-ring hover:bg-accent"
                        >
                          {item.label}
                        </Link>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>

        {activities && (
          <Card>
            <CardHeader className="flex items-center justify-between">
              <CardTitle>最近の操作</CardTitle>
              <Link href="/audit-logs" className="text-sm text-primary hover:underline">
                監査ログを見る
              </Link>
            </CardHeader>
            <CardContent>
              <ActivityList activities={activities} />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
