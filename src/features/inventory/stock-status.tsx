import { StatusBadge } from "@/components/common/status-badge";
import type { ItemPosition } from "@/features/inventory/positions";
import { formatDecimal } from "@/lib/format";

/** 見込みが安全在庫を下回れば「不足」、発注点を下回れば「手配が必要」 */
export function StockStatus({ position }: { position: Pick<ItemPosition, "type" | "unit" | "shortage" | "needsReorder"> }) {
  if (position.shortage.gt(0)) {
    return <StatusBadge tone="danger">{`不足 ${formatDecimal(position.shortage)}${position.unit}`}</StatusBadge>;
  }
  if (position.type === "MATERIAL" && position.needsReorder) {
    return <StatusBadge tone="warning">手配が必要</StatusBadge>;
  }
  return <StatusBadge tone="success">充足</StatusBadge>;
}
