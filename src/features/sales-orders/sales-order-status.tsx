import { StatusBadge } from "@/components/common/status-badge";
import { salesOrderStatusOf } from "@/features/sales-orders/schema";

export function SalesOrderStatusBadge({ order }: { order: Parameters<typeof salesOrderStatusOf>[0] }) {
  const { label, tone } = salesOrderStatusOf(order);
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
