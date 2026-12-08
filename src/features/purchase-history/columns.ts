import type { PurchaseEntry } from "@/features/purchase-history/queries";
import { PURCHASE_ENTRY_LABELS } from "@/features/purchase-history/schema";
import { PURCHASE_ORDER_TYPE_LABELS } from "@/features/purchase-orders/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

const PRICE_COLUMNS: readonly Column<PurchaseEntry>[] = [
  ["単価", (row) => row.unitPrice.toString(), "number"],
  ["前回の単価", (row) => row.previousPrice?.toString() ?? "", "number"],
  ["金額(税抜)", (row) => row.amount.toString(), "number"],
];

export const purchaseHistoryColumns = (showPrice: boolean): readonly Column<PurchaseEntry>[] => [
  ["日付", (row) => formatDate(row.date)],
  ["内容", (row) => PURCHASE_ENTRY_LABELS[row.kind]],
  ["伝票番号", (row) => row.document.number],
  ["発注番号", (row) => row.order.number],
  ["発注の区分", (row) => PURCHASE_ORDER_TYPE_LABELS[row.order.type]],
  ["仕入先", (row) => row.supplier.name],
  ["材料コード", (row) => row.item?.code ?? ""],
  ["品名", (row) => row.name],
  ["材質・仕様", (row) => row.specification],
  ["区分", (row) => row.category],
  ["受入数", (row) => row.quantity.toString(), "number"],
  ["受入時の返品数", (row) => row.rejected.toString(), "number"],
  ["単位", (row) => row.unit],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["納期", (row) => formatDate(row.dueDate)],
  ["遅れた日数", (row) => row.daysLate?.toString() ?? "", "number"],
];
