import Link from "next/link";
import { ColumnChart } from "@/components/common/charts";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { DueDate } from "@/components/common/due-date";
import { Quantity } from "@/components/common/quantity";
import { SectionCard } from "@/components/common/section-card";
import { LeaveBadge, leavePeriod } from "@/features/attendance/leave-actions";
import { LEAVE_TYPE_LABELS } from "@/features/attendance/schema";
import * as dashboard from "@/features/dashboard/queries";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status";
import { monthTick } from "@/features/reports/display";
import { businessToday, formatYen, toIsoDate } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import type { Permission } from "@/lib/permissions";

/** 担当する業務ごとに、ホームに出す表とグラフ。権限は呼び出し側で確認する */

const MoreLink = ({ href, children }: { href: string; children: string }) => (
  <Link href={href} className="text-[13px] whitespace-nowrap text-link hover:underline">
    {children}
  </Link>
);

/** 購買と倉庫: これから届く品物 */
export async function ExpectedReceipts({ permissions }: { permissions: ReadonlySet<Permission> }) {
  const today = businessToday();
  return (
    <TableCard
      title="入荷予定"
      aside={<MoreLink href="/goods-receipts/expected">入荷予定をすべて見る</MoreLink>}
      rows={(await dashboard.expectedReceipts()).next}
      rowKey={(line) => line.id}
      empty="届くのを待っている品物はありません。"
      columns={[
        { label: "納期", value: (line) => <DueDate date={line.dueDate} isLate={isOverdue(line.dueDate, today)} /> },
        {
          label: "発注番号",
          value: ({ purchaseOrder }) => (
            <RelatedLink href={`/purchase-orders/${purchaseOrder.id}`} allowed={permissions.has("purchaseOrders.view")}>
              {purchaseOrder.number}
            </RelatedLink>
          ),
        },
        { label: "仕入先", className: "max-w-40 truncate", value: (line) => line.purchaseOrder.supplier.name },
        { label: "品名", className: "max-w-40 truncate", value: (line) => line.name },
        {
          label: "残り",
          align: "right",
          value: (line) => <Quantity value={line.quantity.sub(line.receivedQuantity)} unit={line.unit} />,
        },
      ]}
    />
  );
}

/** 経理: 入金を待っている請求 */
export async function DueInvoices() {
  const today = businessToday();
  return (
    <TableCard
      title="支払期限の近い請求"
      aside={<MoreLink href="/invoices?status=OPEN&sort=dueDate&dir=asc">未回収の請求をすべて見る</MoreLink>}
      rows={await dashboard.dueInvoices()}
      rowKey={(invoice) => invoice.id}
      empty="入金を待っている請求はありません。"
      columns={[
        { label: "支払期限", value: (invoice) => <DueDate date={invoice.dueDate} isLate={isOverdue(invoice.dueDate, today)} /> },
        {
          label: "請求番号",
          value: (invoice) => (
            <RelatedLink href={`/invoices/${invoice.id}`} allowed>
              {invoice.number}
            </RelatedLink>
          ),
        },
        { label: "得意先", className: "max-w-44 truncate", value: (invoice) => invoice.customer.name },
        { label: "状態", value: (invoice) => <InvoiceStatusBadge invoice={invoice} /> },
        { label: "残り", align: "right", value: (invoice) => formatYen(invoice.totalAmount.sub(invoice.paidAmount)) },
      ]}
    />
  );
}

/** 人事: 残業の推移と、今日からの休暇 */
export async function StaffSections() {
  const [months, leaves] = await Promise.all([dashboard.overtimeByMonth(), dashboard.upcomingLeaves()]);
  return (
    <>
      <SectionCard
        title="1人あたりの残業時間"
        description="直近6か月。今月は昨日までの記録"
        aside={<MoreLink href="/attendance">勤怠を見る</MoreLink>}
      >
        <ColumnChart
          title="1人あたりの残業時間"
          unit="時間"
          series={[{ key: "hours", label: "1人あたりの残業" }]}
          data={months.map(({ month, hours }) => ({ label: monthTick(month), hours: hours.toNumber() }))}
        />
      </SectionCard>
      <TableCard
        title="今日からの休暇"
        aside={<MoreLink href={`/leaves?from=${businessToday()}&dir=asc`}>休暇をすべて見る</MoreLink>}
        rows={leaves}
        rowKey={(row) => row.id}
        empty="これからの休暇はありません。"
        columns={[
          { label: "期間", className: "tabular-nums", value: leavePeriod },
          {
            label: "社員",
            value: (row) => (
              <RelatedLink href={`/attendance/${row.employee.id}?month=${toIsoDate(row.startDate).slice(0, 7)}`} allowed>
                {row.employee.name}
              </RelatedLink>
            ),
          },
          { label: "部署", value: (row) => row.employee.department.name },
          { label: "区分", value: (row) => LEAVE_TYPE_LABELS[row.type] },
          { label: "状態", value: (row) => <LeaveBadge status={row.status} /> },
        ]}
      />
    </>
  );
}
