import Link from "next/link";
import { DetailCard } from "@/components/common/detail-card";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { getPositions } from "@/features/inventory/positions";
import { formatDecimal } from "@/lib/format";
import { db } from "@/server/db";

type StockCardProps = { itemId: string; canOrder?: boolean; canPlan?: boolean };

/** 製品と材料の詳細画面に置く、在庫の見通し。呼び出し側で inventory.view を確認すること */
export async function StockCard({ itemId, canOrder, canPlan }: StockCardProps) {
  const [position] = await getPositions(db, { itemIds: [itemId] });
  if (!position) return null;
  const quantity = (value: { toString(): string }) => `${formatDecimal(value)}${position.unit}`;
  const isMaterial = position.type === "MATERIAL";
  return (
    <DetailCard
      title="在庫"
      aside={
        <div className="flex items-center gap-2">
          {position.shortage.gt(0) && (
            <StatusBadge tone="danger">{`不足 ${quantity(position.shortage)}`}</StatusBadge>
          )}
          {canOrder && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/purchase-orders/new?item=${itemId}`}>発注する</Link>
            </Button>
          )}
          {canPlan && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/production-plans/new?item=${itemId}`}>生産を計画</Link>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <Link href={`/inventory/${itemId}`}>在庫の詳細</Link>
          </Button>
        </div>
      }
      items={[
        ["手持ち", quantity(position.onHand)],
        ["引当", quantity(position.allocated)],
        ["使える在庫", quantity(position.available)],
        isMaterial ? ["発注残", quantity(position.onOrder)] : ["製造中", quantity(position.inProduction)],
      ]}
    />
  );
}
