import { ClipboardCheck, ClipboardPen, PackageCheck, PackageMinus, Play } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ActionButton } from "@/components/common/action-button";
import { ProgressBar } from "@/components/common/progress-bar";
import { Button } from "@/components/ui/button";
import { canApproveInspection } from "@/features/inspections/access";
import { releaseProductionOrderAction } from "@/features/production/actions";
import { DelayBadge, PriorityBadge } from "@/features/production/production-status";
import { type CompletedOrder, type KanbanOrder, RECENT_DAYS } from "@/features/production-progress/queries";
import type { ProductionOrderStatus } from "@/generated/prisma/enums";
import { formatDate, formatDateTime, formatDecimal } from "@/lib/format";
import type { CurrentUser } from "@/server/auth/session";

/** 1 列に並べる枚数。多いときは、一覧へのリンクを添える */
const COLUMN_LIMIT = 30;

const COLUMNS: { status: ProductionOrderStatus; label: string; description: string }[] = [
  { status: "PLANNED", label: "計画", description: "製造指示の発行を待つもの" },
  { status: "RELEASED", label: "指示済", description: "着手を待つもの" },
  { status: "IN_PROGRESS", label: "製造中", description: "工程を進めているもの" },
  { status: "INSPECTION", label: "検査待ち", description: "最終検査と完成の登録を待つもの" },
];

type KanbanProps = { open: KanbanOrder[]; completed: CompletedOrder[]; user: CurrentUser; department: string };

const PRIORITY_ORDER = { URGENT: 0, HIGH: 1, NORMAL: 2 } as const;

/** 製造指示を状態ごとの列に並べる。次に行う操作は、カードのボタンから始められる */
export function Kanban({ open, completed, user, department }: KanbanProps) {
  const listHref = (status: string) =>
    `/production-orders?status=${status}${department === "ALL" ? "" : `&department=${department}`}`;
  return (
    <div className="grid auto-cols-[minmax(13.5rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-3">
      {COLUMNS.map(({ status, label, description }) => {
        const orders = open
          .filter((order) => order.status === status)
          .toSorted(
            (a, b) =>
              PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.dueDate.getTime() - b.dueDate.getTime(),
          );
        return (
          <Column key={status} label={label} description={description} count={orders.length} href={listHref(status)}>
            {orders.slice(0, COLUMN_LIMIT).map((order) => (
              <OrderCard key={order.id} order={order} user={user} />
            ))}
          </Column>
        );
      })}
      <Column
        label="完成"
        description={`直近${RECENT_DAYS}日に完成したもの`}
        count={completed.length}
        href="/production-completions?view=COMPLETED&sort=completedAt&dir=desc"
      >
        {completed.slice(0, COLUMN_LIMIT).map((order) => (
          <li key={order.id} className="rounded-md border bg-card p-3 text-sm">
            <Link href={`/production-orders/${order.id}`} className="font-medium text-primary hover:underline">
              {order.number}
            </Link>
            <p className="mt-1 truncate">{order.item.name}</p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              完成 {formatDecimal(order.completedQuantity)} / {formatDecimal(order.quantity)}
              {order.item.unit}
              <span className="block">{order.completedAt && formatDateTime(order.completedAt)}</span>
            </p>
          </li>
        ))}
      </Column>
    </div>
  );
}

function Column({
  label,
  description,
  count,
  href,
  children,
}: {
  label: string;
  description: string;
  count: number;
  href: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="rounded-lg border bg-muted/50 p-2.5">
      <h2 className="flex items-baseline justify-between px-1 text-sm font-bold">
        {label}
        <span className="text-muted-foreground tabular-nums">{count}件</span>
      </h2>
      <p className="mb-2.5 px-1 text-xs text-muted-foreground">{description}</p>
      <ul className="space-y-2">
        {count === 0 && <li className="px-1 py-6 text-center text-xs text-muted-foreground">該当するものはありません。</li>}
        {children}
      </ul>
      {count > COLUMN_LIMIT && (
        <Link href={href} className="mt-2 block px-1 text-sm text-primary hover:underline">
          ほか{count - COLUMN_LIMIT}件を一覧で見る
        </Link>
      )}
    </section>
  );
}

function OrderCard({ order, user }: { order: KanbanOrder; user: CurrentUser }) {
  const current = order.operations.find((row) => row.status !== "COMPLETED");
  const people = [order.department?.name, order.manager?.name].filter(Boolean).join(" / ");
  return (
    <li className="rounded-md border bg-card p-3 text-sm">
      <p className="flex flex-wrap items-center gap-1.5">
        <Link href={`/production-orders/${order.id}`} className="font-medium text-primary hover:underline">
          {order.number}
        </Link>
        <PriorityBadge priority={order.priority} />
        <DelayBadge delay={order.delay} />
      </p>
      <p className="mt-1 truncate" title={order.item.name}>
        {order.item.name}
      </p>
      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
        {formatDecimal(order.quantity)}
        {order.item.unit} / 必要日 {formatDate(order.dueDate).slice(5)}
        <span className="block truncate">
          {order.salesOrderLine ? order.salesOrderLine.salesOrder.customer.name : "在庫用"}
        </span>
        {people && <span className="block truncate">{people}</span>}
      </p>
      {order.status !== "PLANNED" && (
        <p className="mt-2">
          <ProgressBar value={order.actual} max={100} label={`${order.number}の進み具合`} text={`${order.actual}%`} />
          {current && (
            <span className="block truncate text-xs text-muted-foreground">
              {current.process.name}
              {current.isOutsourced ? "(外注)" : current.assignee && `(${current.assignee.name})`}
            </span>
          )}
        </p>
      )}
      <CardAction order={order} user={user} />
    </li>
  );
}

/** カードの状態に応じた、次の操作。権限がなければ表示しない */
function CardAction({ order, user }: { order: KanbanOrder; user: CurrentUser }) {
  const { permissions } = user;
  const actions: ReactNode[] = [];
  if (order.status === "PLANNED" && permissions.has("productionOrders.approve")) {
    actions.push(
      <ActionButton
        key="release"
        action={releaseProductionOrderAction}
        input={{ id: order.id, version: order.version }}
        size="sm"
        success="製造指示を発行しました"
        dialog={{
          title: "製造指示を発行しますか?",
          description: `${order.number} ${order.item.name}を、現場の作業者に通知し、材料を在庫から引き当てます。`,
          confirmLabel: "発行する",
        }}
      >
        <Play />
        発行
      </ActionButton>,
    );
  }
  if (order.status === "RELEASED" && (permissions.has("workLogs.edit") || permissions.has("inventory.edit"))) {
    actions.push(
      <CardLink key="materials" href={`/production-orders/${order.id}/materials`}>
        <PackageMinus />
        部材を出庫
      </CardLink>,
    );
  }
  // 外注した物が届くまでは、次の作業を始められない
  const operation = order.operations.find((row) => row.status !== "COMPLETED");
  if (
    ["RELEASED", "IN_PROGRESS"].includes(order.status) &&
    operation &&
    !operation.isOutsourced &&
    permissions.has("workLogs.edit")
  ) {
    actions.push(
      <CardLink key="work" href={`/work-logs/new?operation=${operation.id}&from=${order.id}`}>
        <ClipboardPen />
        実績入力
      </CardLink>,
    );
  }
  if (order.status === "INSPECTION" && !order.inspection && permissions.has("inspections.edit")) {
    actions.push(
      <CardLink key="inspection" href={`/inspections/new?order=${order.id}`}>
        <ClipboardCheck />
        最終検査
      </CardLink>,
    );
  }
  if (order.inspection && canApproveInspection(order.inspection, user)) {
    actions.push(
      <CardLink key="complete" href={`/production-orders/${order.id}/complete`}>
        <PackageCheck />
        完成を登録
      </CardLink>,
    );
  }
  return actions.length > 0 && <div className="mt-2.5 flex flex-wrap gap-1.5">{actions}</div>;
}

const CardLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Button variant="outline" size="sm" asChild>
    <Link href={href}>{children}</Link>
  </Button>
);
