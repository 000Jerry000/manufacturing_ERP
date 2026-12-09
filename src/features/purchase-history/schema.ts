import { z } from "zod";
import { listParams } from "@/lib/list-params";

export const PURCHASE_ENTRY_LABELS = { RECEIPT: "入荷", RETURN: "返品" } as const;

export const purchaseHistoryListSchema = z.object({
  q: listParams.text,
  supplier: listParams.id,
  kind: listParams.choice(["ALL", "RECEIPT", "RETURN"], "ALL"),
  type: listParams.choice(["ALL", "MATERIAL", "SUBCONTRACT"], "ALL"),
  category: listParams.code,
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["date", "item", "supplier", "unitPrice", "amount"], "date"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type PurchaseHistoryListParams = z.output<typeof purchaseHistoryListSchema>;
