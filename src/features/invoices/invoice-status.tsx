import { StatusBadge } from "@/components/common/status-badge";
import { invoiceStatusOf } from "@/features/invoices/queries";
import { INVOICE_STATUS } from "@/features/invoices/schema";
import { businessToday } from "@/lib/format";

export function InvoiceStatusBadge({ invoice }: { invoice: Parameters<typeof invoiceStatusOf>[0] }) {
  const { label, tone } = INVOICE_STATUS[invoiceStatusOf(invoice, businessToday())];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
