import Link from "next/link";
import { ColumnChart } from "@/components/common/charts";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { DueDate } from "@/components/common/due-date";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { type Stat, StatTiles } from "@/components/common/stat-tiles";
import { type Task, TaskList } from "@/components/common/task-list";
import { ClockCard } from "@/features/attendance/clock-card";
import { ActivityList } from "@/features/audit-logs/activity-list";
import { listRecentAuditLogs } from "@/features/audit-logs/queries";
import { DueInvoices, ExpectedReceipts, StaffSections } from "@/features/dashboard/duty-sections";
import { FlowBoard } from "@/features/dashboard/flow-board";
import * as dashboard from "@/features/dashboard/queries";
import { canViewSalesPrice } from "@/features/items/access";
import { monthTick, yen } from "@/features/reports/display";
import { salesWithPrior } from "@/features/reports/trade-queries";
import { loadFlowSetting } from "@/features/settings/service";
import { getRunningWork } from "@/features/work-logs/queries";
import { CurrentWork } from "@/features/work-logs/work-actions";
import { businessToday, formatLongDate } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { marginOf } from "@/lib/money";
import type { Permission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { addMonths } from "@/lib/work-calendar";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";

const RECENT_ACTIVITY_LIMIT = 8;
/** 仕事の流れの図に件数がある業務。図を出すときは、同じ数字を重ねて出さない */
const FLOW_PATHS = ["/quotations", "/sales-orders", "/production-orders", "/invoices"];

export default async function HomePage() {
  const user = await requireUser();
  const can = (permission: Permission) => user.permissions.has(permission);
  const today = businessToday();
  const canApprove = [...user.permissions].some((permission) => permission.endsWith(".approve"));
  const canSeeShipping = can("shipments.view") && can("salesOrders.view");
  // システム管理者はすべての権限を持つため、担当する業務は決められない
  const isInCharge = (permission: Permission) => !user.isAdmin && can(permission);
  const duties = {
    receipts: isInCharge("goodsReceipts.edit"),
    payments: isInCharge("payments.edit"),
    staff: isInCharge("attendance.edit"),
  };

  const canWork = can("workLogs.edit") && can("processes.view");

  const [{ usesFlowMenu, linksInventory }, processes, currentWork] = await Promise.all([
    loadFlowSetting(db),
    canWork ? dashboard.processSummary() : null,
    canWork ? getRunningWork(user.id) : null,
  ]);
  const [approvals, stats, shipping, months, loads, activities] = await Promise.all([
    canApprove ? dashboard.pendingApprovals(user) : [],
    loadStats(user.permissions, processes, isInCharge),
    canSeeShipping ? dashboard.shippingSummary() : null,
    can("sales.view")
      ? salesWithPrior({ from: addMonths(today.slice(0, 7), -11), to: today.slice(0, 7) })
      : null,
    can("productionPlans.view") ? dashboard.upcomingLoads(today) : null,
    can("auditLogs.view") ? listRecentAuditLogs(RECENT_ACTIVITY_LIMIT) : null,
  ]);
  const tiles = usesFlowMenu
    ? stats.tiles.filter(({ href }) => !FLOW_PATHS.includes(href?.split("?")[0] ?? ""))
    : stats.tiles;
  const showMargin = can("costs.view");
  const hasMain = tiles.length > 0 || !!months || !!processes || !!shipping || Object.values(duties).some(Boolean);
  const hasSide = canApprove || stats.alerts.length > 0 || !!loads || !!activities;

  return (
    <>
      <PageHeader
        title={`${user.name} さん、お疲れさまです`}
        crumb="ホーム"
        description={`${formatLongDate(new Date())} / ${user.roleNames.join("、")}`}
      />
      {user.employeeId && <ClockCard employeeId={user.employeeId} showLink />}

      <CurrentWork log={currentWork} />
      {usesFlowMenu && <FlowBoard permissions={user.permissions} linksInventory={linksInventory} />}

      <div className={cn("grid items-start gap-4", hasSide && hasMain && "lg:grid-cols-[minmax(0,1fr)_20rem]")}>
        {hasMain && (
          <div className="grid min-w-0 gap-4">
            {tiles.length > 0 && <StatTiles stats={tiles} className="mb-0" />}
            {months && (
              <SectionCard
                title={showMargin ? "月別の売上高と粗利" : "月別の売上高"}
                description="直近12か月。金額は税抜で、このシステムを使い始める前の売上を含む"
                aside={
                  <Link
                    href={can("reports.view") ? "/analysis/sales" : "/sales/summary"}
                    className="text-[13px] whitespace-nowrap text-link hover:underline"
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
            {processes && (
              <TableCard
                title="着手できる工程"
                aside={
                  <Link href="/processes?state=READY" className="text-[13px] whitespace-nowrap text-link hover:underline">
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
            {duties.staff && <StaffSections />}
            {duties.payments && <DueInvoices />}
            {duties.receipts && <ExpectedReceipts permissions={user.permissions} />}
            {shipping && (
              <TableCard
                title="納期の近い受注"
                aside={
                  <Link
                    href={linksInventory ? "/shipments/waiting" : "/sales-orders?status=CONFIRMED"}
                    className="text-[13px] whitespace-nowrap text-link hover:underline"
                  >
                    {linksInventory ? "出荷予定をすべて見る" : "受注をすべて見る"}
                  </Link>
                }
                rows={shipping.next}
                rowKey={(line) => line.id}
                empty="納期を待っている受注はありません。"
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
          </div>
        )}
        {hasSide && (
          <div className={cn("grid min-w-0 gap-4", hasMain ? "sm:max-lg:grid-cols-2" : "lg:grid-cols-2")}>
            {canApprove && (
              <TaskList
                title="承認を待っている申請"
                empty="あなたが承認する申請はありません。"
                tasks={approvals.map(({ label, count, href }) => ({ label, href, value: `${count}件` }))}
              />
            )}
            {stats.alerts.length > 0 && <TaskList title="遅れと不足" empty="" tasks={stats.alerts} />}
            {loads && (
              <SectionCard
                title="工程の負荷"
                description="今日から2週間の予定時間 ÷ 稼働日の能力"
                aside={
                  <Link href="/production-plans" className="text-[13px] whitespace-nowrap text-link hover:underline">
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
            {activities && (
              <SectionCard
                title="最近の操作"
                aside={
                  <Link href="/audit-logs" className="text-[13px] whitespace-nowrap text-link hover:underline">
                    監査ログを見る
                  </Link>
                }
              >
                <ActivityList activities={activities} />
              </SectionCard>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** 参照できる業務の数字だけを集計する。遅れや不足は、業務の状況と分けて示す */
async function loadStats(
  permissions: ReadonlySet<Permission>,
  processes: Awaited<ReturnType<typeof dashboard.processSummary>> | null,
  isInCharge: (permission: Permission) => boolean,
): Promise<{ tiles: Stat[]; alerts: Task[] }> {
  const when = async (permission: Permission, load: () => Promise<(Stat | Task)[]>) =>
    permissions.has(permission) ? load() : [];
  const whenInCharge = async (permission: Permission, load: () => Promise<(Stat | Task)[]>) =>
    isInCharge(permission) ? load() : [];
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
        { label: "完成前の指示書", value: `${open}件`, href: "/production-orders?status=OPEN" },
        {
          label: "必要日を過ぎた指示書",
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
    whenInCharge("purchaseOrders.edit", async () => {
      const { waiting, suggestions, urgent } = await dashboard.purchasingSummary();
      return [
        { label: "発注待ちの依頼", value: `${waiting}件`, note: "承認済の購買依頼", href: "/purchase-requests/waiting" },
        {
          label: "手配の提案",
          value: `${suggestions}件`,
          note: `手配の期限が来ているもの ${urgent}件`,
          href: "/purchase-requests/suggestions",
        },
      ];
    }),
    whenInCharge("goodsReceipts.edit", async () => {
      const { total, due } = await dashboard.expectedReceipts();
      return [{ label: "入荷予定", value: `${total}件`, note: `今日までの分 ${due}件`, href: "/goods-receipts/expected" }];
    }),
    whenInCharge("invoices.edit", async () => {
      const { count, amount } = await dashboard.billingSummary();
      return [{ label: "締め処理を待つ得意先", value: `${count}社`, note: yen(amount), href: "/invoices/closing" }];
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
    whenInCharge("attendance.edit", async () => {
      const { missing, obligation } = await dashboard.staffSummary();
      return [
        {
          label: "年5日の有給を取り終えていない人",
          value: `${obligation}名`,
          note: "付与から1年以内に5日の取得が必要",
          href: "/leaves/balances?state=OBLIGATION",
        },
        { label: "打刻もれ", value: `${missing}件`, href: "/attendance/corrections", alert: missing > 0 },
      ];
    }),
  ]);
  const all = groups.flat();
  return {
    tiles: all.filter((stat) => stat.alert === undefined),
    alerts: all.filter((stat): stat is Task => stat.alert !== undefined),
  };
}
