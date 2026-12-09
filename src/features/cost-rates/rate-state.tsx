import { StatusBadge } from "@/components/common/status-badge";
import { rateStateLabel } from "@/features/cost-rates/columns";

export const RateStateBadge = ({ row }: { row: { isCurrent: boolean; isFuture: boolean } }) => (
  <StatusBadge tone={row.isCurrent ? "success" : row.isFuture ? "info" : "neutral"}>{rateStateLabel(row)}</StatusBadge>
);
