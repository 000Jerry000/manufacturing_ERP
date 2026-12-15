import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { MonthNav } from "@/components/common/month-nav";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { TableCell, TableRow } from "@/components/ui/table";
import { PAYABLE_PERMISSIONS } from "@/features/payables/access";
import { addPayables, listPayables, payableSchema } from "@/features/payables/queries";
import { rangeText } from "@/features/work-logs/summary";
import { formatDate, formatYen, fromIsoDate } from "@/lib/format";
import type { Decimal } from "@/lib/money";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { monthLabel } from "@/lib/work-calendar";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "支払予定" };

const deduction = (amount: Decimal) => (amount.isZero() ? "–" : formatYen(amount.neg()));

export default async function PayablesPage({ searchParams }: PageProps<"/payables">) {
  const { permissions } = await requireUser();
  if (!PAYABLE_PERMISSIONS.some((permission) => permissions.has(permission))) forbidden();
  const { month } = payableSchema.parse(await searchParams);
  const rows = await listPayables(month);
  const total = addPayables(rows);

  return (
    <>
      <PageHeader
        title="支払予定"
        description="材料と外注加工の検収額から返品を引き、仕入先ごとの締日と支払日でまとめた金額です。仕入先の請求書との照らし合わせに使います。"
        actions={
          <>
            <MonthNav path="/payables" month={month} />
            <ExportButtons path="/payables/export" params={{ month }} />
          </>
        }
      />
      <TableCard
        title={`${monthLabel(month)}に支払う金額(${rows.length}社)`}
        rows={rows}
        rowKey={(row) => row.id}
        empty={`${monthLabel(month)}に支払う予定はありません。`}
        columns={[
          { label: "支払予定日", value: (row) => formatDate(fromIsoDate(row.dueDate)) },
          {
            label: "仕入先",
            value: (row) => (
              <RelatedLink href={`/suppliers/${row.id}`} allowed={permissions.has("suppliers.view")}>
                {row.name}
              </RelatedLink>
            ),
          },
          { label: "支払条件", value: (row) => formatPaymentTerms(row) },
          {
            label: "検収した期間",
            value: (row) => (
              <RelatedLink
                href={`/goods-receipts?${new URLSearchParams({ supplier: row.id, from: row.from, to: row.to })}`}
                allowed={permissions.has("goodsReceipts.view")}
              >
                {rangeText(row)}({row.receiptCount}件)
              </RelatedLink>
            ),
          },
          { label: "検収額(税抜)", align: "right", value: (row) => formatYen(row.received) },
          {
            label: "返品(税抜)",
            align: "right",
            value: (row) => deduction(row.returned),
          },
          { label: "消費税", align: "right", value: (row) => formatYen(row.taxAmount) },
          {
            label: "支払予定額(税込)",
            align: "right",
            value: (row) => <strong>{formatYen(row.totalAmount)}</strong>,
          },
          {
            label: "締め",
            value: (row) =>
              row.isClosed ? (
                <StatusBadge tone="success">締め済</StatusBadge>
              ) : (
                <StatusBadge tone="info">締め前</StatusBadge>
              ),
          },
        ]}
        footer={
          <TableRow>
            <TableCell colSpan={4}>合計</TableCell>
            {[
              formatYen(total.received),
              deduction(total.returned),
              formatYen(total.taxAmount),
              formatYen(total.totalAmount),
            ].map((value, index) => (
              <TableCell key={index} className="text-right tabular-nums">
                {value}
              </TableCell>
            ))}
            <TableCell />
          </TableRow>
        }
      />
      <p className="mt-3 text-xs text-muted-foreground">
        「締め前」の仕入先は、締日までの入荷で金額が増えます。実際に支払ったかどうかは、この画面では記録しません。
      </p>
    </>
  );
}
