import { ActionBadge } from "@/features/audit-logs/action-badge";
import { AuditChangesDialog } from "@/features/audit-logs/audit-changes-dialog";
import type { AuditAction } from "@/generated/prisma/enums";
import type { AuditChanges } from "@/lib/audit";
import { formatDateTime } from "@/lib/format";

type Activity = {
  id: string;
  occurredAt: Date;
  actorName: string;
  action: AuditAction;
  summary: string;
  changes?: AuditChanges | null;
};

export function ActivityList({ activities }: { activities: Activity[] }) {
  if (activities.length === 0) {
    return <p className="text-[13px] text-muted-foreground">操作の記録はありません。</p>;
  }
  return (
    <ul className="divide-y text-[13px] leading-5">
      {activities.map((activity) => (
        <li key={activity.id} className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
          <span className="w-20 shrink-0">
            <ActionBadge action={activity.action} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block">{activity.summary}</span>
            <span className="block text-xs text-muted-foreground tabular-nums">
              {formatDateTime(activity.occurredAt)} {activity.actorName}
            </span>
          </span>
          {activity.changes && <AuditChangesDialog summary={activity.summary} changes={activity.changes} />}
        </li>
      ))}
    </ul>
  );
}
