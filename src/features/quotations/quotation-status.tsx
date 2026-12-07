import { StatusBadge } from "@/components/common/status-badge";
import { QUOTATION_STATUS } from "@/features/quotations/schema";
import type { QuotationStatus } from "@/generated/prisma/enums";

export function QuotationStatusBadge({ status }: { status: QuotationStatus }) {
  const { label, tone } = QUOTATION_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
