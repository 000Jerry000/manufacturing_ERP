import { StatusBadge } from "@/components/common/status-badge";
import { PURCHASE_REQUEST_PROGRESS, type PurchaseRequestProgress } from "@/features/purchase-requests/schema";

export function RequestProgressBadge({ progress }: { progress: PurchaseRequestProgress }) {
  const { label, tone } = PURCHASE_REQUEST_PROGRESS[progress];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
