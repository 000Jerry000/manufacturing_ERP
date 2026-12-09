import { StatusBadge } from "@/components/common/status-badge";
import { SALES_ORDER_STATUS } from "@/features/sales-orders/schema";
import type { SalesOrderStatus } from "@/generated/prisma/enums";

export function SalesOrderStatusBadge({ status }: { status: SalesOrderStatus }) {
  const { label, tone } = SALES_ORDER_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
