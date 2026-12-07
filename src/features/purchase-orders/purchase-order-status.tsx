import { StatusBadge } from "@/components/common/status-badge";
import { PURCHASE_ORDER_STATUS } from "@/features/purchase-orders/schema";
import type { PurchaseOrderStatus } from "@/generated/prisma/enums";

export function PurchaseOrderStatusBadge({ status }: { status: PurchaseOrderStatus }) {
  const { label, tone } = PURCHASE_ORDER_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
