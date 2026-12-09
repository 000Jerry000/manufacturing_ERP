import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { ListTotals } from "@/components/common/list-totals";
import { PaymentStatusBadge } from "@/features/payments/payment-status";
import { listPayments, unappliedOf } from "@/features/payments/queries";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS, paymentListSchema } from "@/features/payments/schema";
import { filterOptionsOf, statusFilterOptions } from "@/lib/fields";
import { formatDate, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "入金" };

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  const { permissions } = await requirePermission("payments.view");
  const params = paymentListSchema.parse(await searchParams);
  const { total, rows, amount, fee } = await listPayments(params);

  return (
    <DataList
      title="入金"
      description="得意先からの入金と、請求への消込の記録です。"
      path="/payments"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.customer.name}`}
      create={permissions.has("payments.edit") && { href: "/payments/new", label: "入金を登録" }}
      empty="条件に一致する入金はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "入金番号・請求番号・得意先・振込名義" },
        { type: "select", name: "method", label: "入金方法", options: filterOptionsOf(PAYMENT_METHOD_LABELS) },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(PAYMENT_STATUS) },
        { type: "date", name: "from", label: "入金日(から)" },
        { type: "date", name: "to", label: "入金日(まで)" },
      ]}
      columns={[
        {
          label: "入金番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/payments/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <PaymentStatusBadge payment={row} /> },
        { label: "入金日", sortKey: "receivedOn", value: (row) => formatDate(row.receivedOn) },
        { label: "得意先", value: (row) => row.customer.name },
        { label: "入金方法", value: (row) => PAYMENT_METHOD_LABELS[row.method] },
        {
          label: "請求番号",
          className: "max-w-60 truncate",
          value: (row) => [...new Set(row.allocations.map((item) => item.invoice.number))].join("、") || "–",
        },
        { label: "入金額", sortKey: "amount", align: "right", value: (row) => formatYen(row.amount) },
        {
          label: "振込手数料",
          align: "right",
          value: (row) => (row.feeAmount.isZero() ? "–" : formatYen(row.feeAmount)),
        },
        {
          label: "未消込",
          align: "right",
          value: (row) => (row.cancelledAt || unappliedOf(row).isZero() ? "–" : formatYen(unappliedOf(row))),
        },
      ]}
      summary={
        <ListTotals
          items={[
            ["入金額", formatYen(amount)],
            ["振込手数料", formatYen(fee)],
          ]}
        />
      }
    />
  );
}
