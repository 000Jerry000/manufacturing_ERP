import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { ListTotals } from "@/components/common/list-totals";
import { InvoiceNav } from "@/features/invoices/invoice-nav";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status";
import { listInvoices } from "@/features/invoices/queries";
import { BILLING_TYPE_LABELS, INVOICE_STATUS, billingLabel, invoiceListSchema } from "@/features/invoices/schema";
import { filterOptionsOf, statusFilterOptions } from "@/lib/fields";
import { formatDate, formatYen } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "請求" };

export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const { permissions } = await requirePermission("invoices.view");
  const params = invoiceListSchema.parse(await searchParams);
  const { total, rows, billed, outstanding } = await listInvoices(params);

  return (
    <DataList
      title="請求"
      description="締日までの売上をまとめた締め請求と、選んだ売上だけの都度請求です。"
      path="/invoices"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => `${row.number} ${row.customer.name}`}
      create={permissions.has("invoices.edit") && { href: "/invoices/closing", label: "締め処理" }}
      empty="条件に一致する請求はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "請求番号・得意先" },
        {
          type: "select",
          name: "status",
          label: "状態",
          options: statusFilterOptions(INVOICE_STATUS, { OPEN: { label: "入金が残っている請求" } }),
        },
        { type: "select", name: "type", label: "請求の種類", options: filterOptionsOf(BILLING_TYPE_LABELS) },
        { type: "date", name: "from", label: "締日(から)" },
        { type: "date", name: "to", label: "締日(まで)" },
      ]}
      columns={[
        {
          label: "請求番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/invoices/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <InvoiceStatusBadge invoice={row} /> },
        { label: "得意先", value: (row) => row.customer.name },
        { label: "請求の種類", sortKey: "closingDate", value: billingLabel },
        { label: "請求日", value: (row) => formatDate(row.issueDate) },
        { label: "支払期限", sortKey: "dueDate", value: (row) => formatDate(row.dueDate) },
        { label: "請求額(税込)", sortKey: "totalAmount", align: "right", value: (row) => formatYen(row.totalAmount) },
        { label: "入金済", align: "right", value: (row) => formatYen(row.paidAmount) },
        {
          label: "未入金",
          align: "right",
          value: (row) => (row.cancelledAt ? "–" : formatYen(row.totalAmount.sub(row.paidAmount))),
        },
      ]}
      summary={
        <ListTotals
          items={[
            ["請求額", formatYen(billed)],
            ["未入金", formatYen(outstanding)],
          ]}
        />
      }
    >
      <InvoiceNav current="/invoices" permissions={permissions} />
    </DataList>
  );
}
