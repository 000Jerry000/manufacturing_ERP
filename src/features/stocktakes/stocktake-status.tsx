import { StatusBadge } from "@/components/common/status-badge";
import { STOCKTAKE_STATUS } from "@/features/stocktakes/schema";
import type { StocktakeStatus } from "@/generated/prisma/enums";

export function StocktakeStatusBadge({ status }: { status: StocktakeStatus }) {
  const { label, tone } = STOCKTAKE_STATUS[status];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
