import { StatusBadge } from "@/components/common/status-badge";
import { SUPPLIER_RATINGS, type SupplierRating } from "@/features/supplier-performance/schema";

export function RatingBadge({ rating }: { rating: SupplierRating | null }) {
  if (!rating) return <StatusBadge tone="neutral">入荷なし</StatusBadge>;
  const { label, description, tone } = SUPPLIER_RATINGS[rating];
  return (
    <span title={description}>
      <StatusBadge tone={tone}>評価 {label}</StatusBadge>
    </span>
  );
}
