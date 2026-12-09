import { StatusBadge } from "@/components/common/status-badge";
import { purchaseOrderProgress } from "@/features/purchase-orders/schema";

export function PurchaseOrderStatusBadge({ order }: { order: Parameters<typeof purchaseOrderProgress>[0] }) {
  const { label, tone } = purchaseOrderProgress(order);
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
