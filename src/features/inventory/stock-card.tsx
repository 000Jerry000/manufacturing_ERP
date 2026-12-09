import Link from "next/link";
import { DetailCard } from "@/components/common/detail-card";
import { Button } from "@/components/ui/button";
import { getPositions } from "@/features/inventory/positions";
import { StockStatus } from "@/features/inventory/stock-status";
import { formatDecimal } from "@/lib/format";
import { db } from "@/server/db";

type StockCardProps = { itemId: string; canOrder?: boolean; canRequest?: boolean; canPlan?: boolean };

/** 製品と材料の詳細画面に置く、在庫の見通し。呼び出し側で inventory.view を確認すること */
export async function StockCard({ itemId, canOrder, canRequest, canPlan }: StockCardProps) {
  const [position] = await getPositions(db, { itemIds: [itemId] });
  if (!position) return null;
  const quantity = (value: { toString(): string }) => `${formatDecimal(value)}${position.unit}`;
  const isMaterial = position.type === "MATERIAL";
  return (
    <DetailCard
      title="在庫"
      aside={
        <div className="flex items-center gap-2">
          {(position.shortage.gt(0) || (isMaterial && position.needsReorder)) && <StockStatus position={position} />}
          {canRequest && !canOrder && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/purchase-requests/new?item=${itemId}`}>購買を依頼</Link>
            </Button>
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
        isMaterial
          ? ["発注残・依頼中", `${quantity(position.onOrder)}・${quantity(position.requested)}`]
          : ["製造中", quantity(position.inProduction)],
      ]}
    />
  );
}
