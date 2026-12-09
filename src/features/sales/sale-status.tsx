import { StatusBadge } from "@/components/common/status-badge";
import { type SaleDetail, saleStatusOf } from "@/features/sales/queries";
import { SALE_STATUS } from "@/features/sales/schema";

export function SaleStatusBadge({ sale }: { sale: Pick<SaleDetail, "reversesId" | "reversedBy" | "invoices"> }) {
  const { label, tone } = SALE_STATUS[saleStatusOf(sale)];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
