import "server-only";
import type { Suggestion } from "@/features/replenishment/queries";
import type { SuggestionRow } from "@/features/replenishment/suggestion-form";
import { formatDate, fromIsoDate } from "@/lib/format";

/** 画面に渡す形にする。showPrice を false にすると、単価を渡さない */
export const toSuggestionRow = (row: Suggestion, showPrice: boolean): SuggestionRow => ({
  itemId: row.position.itemId,
  code: row.position.code,
  name: row.position.name,
  specification: row.specification,
  unit: row.position.unit,
  supplier: row.supplier?.name ?? null,
  onHand: row.position.onHand.toString(),
  allocated: row.position.allocated.toString(),
  planned: row.position.planned.toString(),
  incoming: row.position.onOrder.add(row.position.requested).toString(),
  projected: row.projected.toString(),
  safetyStock: row.position.safetyStock.toString(),
  reorderPoint: row.position.reorderPoint.toString(),
  leadTimeDays: row.position.leadTimeDays,
  quantity: row.quantity.toString(),
  urgency: row.urgency,
  reason: row.stockoutOn
    ? `${formatDate(fromIsoDate(row.stockoutOn))}に欠品`
    : row.belowSafetyOn
      ? `${formatDate(fromIsoDate(row.belowSafetyOn))}に安全在庫を下回る`
      : "発注点を下回る",
  orderBy: formatDate(fromIsoDate(row.orderBy)),
  arrival: formatDate(fromIsoDate(row.arrival)),
  unitPrice: showPrice ? row.unitPrice.toString() : null,
});
