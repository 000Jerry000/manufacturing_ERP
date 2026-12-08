import { ChevronRight, CircleCheck } from "lucide-react";
import Link from "next/link";
import { ColumnChart } from "@/components/common/charts";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { DueDate } from "@/components/common/due-date";
import { Quantity } from "@/components/common/quantity";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { type Stat, StatTiles } from "@/components/common/stat-tiles";
import { ClockCard } from "@/features/attendance/clock-card";
import { ActivityList } from "@/features/audit-logs/activity-list";
import { listRecentAuditLogs } from "@/features/audit-logs/queries";
import * as dashboard from "@/features/dashboard/queries";
import { canViewSalesPrice } from "@/features/items/access";
import { monthTick, yen } from "@/features/reports/display";
import { salesByMonth } from "@/features/reports/queries";
import { getRunningWork } from "@/features/work-logs/queries";
import { CurrentWork } from "@/features/work-logs/work-actions";
import { businessToday, formatLongDate } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { marginOf } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { addMonths } from "@/lib/work-calendar";
import { requireUser } from "@/server/auth/session";

const RECENT_ACTIVITY_LIMIT = 8;

export default async function HomePage() {
  const user = await requireUser();
  const can = (permission: Permission) => user.permissions.has(permission);
  const today = businessToday();
  const canApprove = [...user.permissions].some((permission) => permission.endsWith(".approve"));
  const canSeeShipping = can("shipments.view") && can("salesOrders.view");

  const canWork = can("workLogs.edit") && can("processes.view");

  const [processes, currentWork] = canWork
    ? await Promise.all([dashboard.processSummary(), getRunningWork(user.id)])
    : [null, null];
  const [approvals, stats, shipping, months, loads, activities] = await Promise.all([
    canApprove ? dashboard.pendingApprovals(user) : [],
    loadStats(user.permissions, processes),
    canSeeShipping ? dashboard.shippingSummary() : null,
    can("sales.view")
      ? salesByMonth({ from: addMonths(today.slice(0, 7), -11), to: today.slice(0, 7) })
      : null,
    can("productionPlans.view") ? dashboard.upcomingLoads(today) : null,
    can("auditLogs.view") ? listRecentAuditLogs(RECENT_ACTIVITY_LIMIT) : null,
  ]);
  const showMargin = can("costs.view");

  return (
    <>
      <div className="mb-5">
        <p className="text-sm text-muted-foreground">{formatLongDate(new Date())}</p>
        <h1 className="mt-1 text-xl font-bold">{user.name} さん、お疲れさまです</h1>
        <p className="mt-1 text-sm text-muted-foreground">ロール: {user.roleNames.join("、")}</p>
      </div>
      {user.employeeId && <ClockCard employeeId={user.employeeId} showLink />}

      <CurrentWork log={currentWork} />

      {canApprove && (
        <section aria-label="承認を待っている申請" className="mb-5 rounded-lg border bg-card px-4 py-3">
          <h2 className="text-sm font-bold">承認を待っている申請</h2>
          {approvals.length === 0 ? (
            <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
              <CircleCheck className="size-4" aria-hidden />
              あなたが承認する申請はありません。
            </p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2">
              {approvals.map((row) => (
                <li key={row.href}>
                  <Link
                    href={row.href}
                    className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors hover:border-ring hover:bg-accent"
                  >
                    {row.label}
                    <strong className="tabular-nums">{row.count}件</strong>
                    <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {stats.length > 0 && <StatTiles stats={stats} />}

      <div className="grid items-start gap-5 xl:grid-cols-2">
        {months && (
          <SectionCard
            title={showMargin ? "月別の売上高と粗利" : "月別の売上高"}
            description="直近12か月。金額は税抜"
            aside={
              <Link
                href={can("reports.view") ? "/analysis/sales" : "/sales/summary"}
                className="text-sm whitespace-nowrap text-primary hover:underline"
              >
                売上の分析
              </Link>
            }
          >
            <ColumnChart
              title={showMargin ? "月別の売上高と粗利" : "月別の売上高"}
              unit="円"
              series={[{ key: "amount", label: "売上高" }, ...(showMargin ? [{ key: "profit", label: "粗利" }] : [])]}
              data={months.map((row) => ({
                label: monthTick(row.month),
                amount: row.amount.toNumber(),
                ...(showMargin && { profit: row.amount.sub(row.cost).round().toNumber() }),
              }))}
            />
          </SectionCard>
        )}
        {loads && (
          <SectionCard
            title="工程の負荷"
            description="今日から2週間の予定時間 ÷ 稼働日の能力"
            aside={
              <Link href="/production-plans" className="text-sm whitespace-nowrap text-primary hover:underline">
                生産計画
              </Link>
            }
          >
            <RankedBars
              max={100}
              empty="工程が登録されていません。"
              bars={loads.map((load) => ({
                key: load.id,
                label: load.name,
                value: load.rate,
                display: `${load.rate}%`,
                alert: load.rate > 100,
              }))}
            />
          </SectionCard>
        )}
        {processes && (
          <TableCard
            title="着手できる工程"
            aside={
              <Link href="/processes?state=READY" className="text-sm text-primary hover:underline">
                工程管理で始める
              </Link>
            }
            rows={processes.next}
            rowKey={({ operation }) => operation.id}
            empty="着手できる工程はありません。"
            columns={[
              { label: "工程", value: ({ operation }) => operation.process.name },
              {
                label: "製造番号",
                value: ({ order }) => (
                  <RelatedLink href={`/production-orders/${order.id}`} allowed={can("productionOrders.view")}>
                    {order.number}
                  </RelatedLink>
                ),
              },
              { label: "製品", className: "max-w-40 truncate", value: ({ order }) => order.item.name },
              {
                label: "残り",
                align: "right",
                value: ({ order, remaining }) => <Quantity value={remaining} unit={order.item.unit} />,
              },
              {
                label: "予定",
                value: ({ operation, isLate }) => <DueDate date={operation.plannedEnd} isLate={isLate} />,
              },
            ]}
          />
        )}
        {shipping && (
          <TableCard
            title="納期の近い受注"
            aside={
              <Link href="/shipments/waiting" className="text-sm text-primary hover:underline">
                出荷予定をすべて見る
              </Link>
            }
            rows={shipping.next}
            rowKey={(line) => line.id}
            empty="出荷を待っている受注はありません。"
            columns={[
              {
                label: "納期",
                value: (line) => <DueDate date={line.dueDate} isLate={isOverdue(line.dueDate, today)} />,
              },
              {
                label: "受注番号",
                value: (line) => (
                  <RelatedLink href={`/sales-orders/${line.salesOrder.id}`} allowed>
                    {line.salesOrder.number}
                  </RelatedLink>
                ),
              },
              { label: "得意先", className: "max-w-32 truncate", value: (line) => line.salesOrder.customer.name },
              { label: "製品", className: "max-w-32 truncate", value: (line) => line.name },
              { label: "残り", align: "right", value: (line) => <Quantity value={line.remaining} unit={line.unit} /> },
            ]}
          />
        )}
        {activities && (
          <SectionCard
            title="最近の操作"
            aside={
              <Link href="/audit-logs" className="text-sm whitespace-nowrap text-primary hover:underline">
                監査ログを見る
              </Link>
            }
          >
            <ActivityList activities={activities} />
          </SectionCard>
        )}
      </div>
    </>
  );
}

/** 参照できる業務の数字だけを集計する */
async function loadStats(
  permissions: ReadonlySet<Permission>,
  processes: Awaited<ReturnType<typeof dashboard.processSummary>> | null,
): Promise<Stat[]> {
  const when = async (permission: Permission, load: () => Promise<Stat[]>) =>
    permissions.has(permission) ? load() : [];
  const groups = await Promise.all([
    when("sales.view", async () => {
      const { current, previous, from, to } = await dashboard.monthlySales();
      const margin = marginOf(current.amount, current.cost);
      const href = `/sales?from=${from}&to=${to}`;
      return [
        { label: "今月の売上高", value: yen(current.amount), note: `先月 ${yen(previous.amount)}`, href },
        ...(permissions.has("costs.view")
          ? [
              {
                label: "今月の粗利",
                value: yen(margin.profit),
                note: `粗利率 ${margin.rate} / 先月 ${yen(previous.amount.sub(previous.cost))}`,
                href: "/sales/summary",
              },
            ]
          : []),
      ];
    }),
    when("quotations.view", async () => {
      const { open, pending, amount } = await dashboard.quotationSummary();
      return [
        {
          label: "進行中の見積",
          value: `${open}件`,
          note: `承認待ち ${pending}件 / 合計 ${yen(amount)}(税抜)`,
          href: "/quotations?status=OPEN",
        },
      ];
    }),
    when("salesOrders.view", async () => {
      const { open, late, backlog } = await dashboard.orderSummary();
      return [
        {
          label: "確定している受注(出荷前)",
          value: `${open}件`,
          note: canViewSalesPrice(permissions) ? `受注残高 ${yen(backlog)}` : undefined,
          href: "/sales-orders?status=CONFIRMED",
        },
        { label: "納期遅れの受注", value: `${late}件`, href: "/sales-orders?status=LATE", alert: late > 0 },
      ];
    }),
    when("productionOrders.view", async () => {
      const { open, late } = await dashboard.productionSummary();
      return [
        { label: "完成前の製造指示", value: `${open}件`, href: "/production-orders?status=OPEN" },
        {
          label: "必要日を過ぎた製造指示",
          value: `${late}件`,
          href: "/production-orders?status=LATE",
          alert: late > 0,
        },
      ];
    }),
    processes
      ? [
          { label: "着手できる工程", value: `${processes.ready}件`, href: "/processes?state=READY" },
          {
            label: "予定より遅れている工程",
            value: `${processes.late}件`,
            href: "/processes?state=LATE",
            alert: processes.late > 0,
          },
        ]
      : [],
    when("inventory.view", async () => {
      const count = await dashboard.shortItemCount();
      return [{ label: "不足している品目", value: `${count}件`, href: "/inventory?status=SHORT", alert: count > 0 }];
    }),
    when("purchaseOrders.view", async () => {
      const count = await dashboard.latePurchaseCount();
      return [{ label: "入荷が遅れている発注", value: `${count}件`, href: "/purchase-orders?status=LATE", alert: count > 0 }];
    }),
    when("invoices.view", async () => {
      const { open, overdue } = await dashboard.receivableSummary();
      return [
        { label: "未回収の請求", value: yen(open.amount), note: `${open.count}件`, href: "/invoices?status=OPEN" },
        {
          label: "期日を過ぎた未回収の請求",
          value: yen(overdue.amount),
          note: `${overdue.count}件`,
          href: "/invoices?status=OVERDUE",
          alert: overdue.count > 0,
        },
      ];
    }),
    when("attendance.view", async () => {
      const { employees, present, absent } = await dashboard.todayAttendance();
      return [
        { label: "今日の出勤", value: `${present}名`, note: `在籍 ${employees}名 / 休み ${absent}名`, href: "/attendance" },
      ];
    }),
  ]);
  return groups.flat();
}
