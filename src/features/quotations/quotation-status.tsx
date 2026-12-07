import { StatusBadge } from "@/components/common/status-badge";
import { QUOTATION_DISPLAY_STATUS, quotationStatusOf } from "@/features/quotations/schema";
import { businessToday } from "@/lib/format";

export function QuotationStatusBadge({ quotation }: { quotation: Parameters<typeof quotationStatusOf>[0] }) {
  const { label, tone } = QUOTATION_DISPLAY_STATUS[quotationStatusOf(quotation, businessToday())];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
