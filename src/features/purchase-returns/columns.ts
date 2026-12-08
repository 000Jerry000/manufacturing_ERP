import type { PurchaseReturnLineRow } from "@/features/purchase-returns/queries";
import { RETURN_HANDLING_LABELS, handlingOf } from "@/features/purchase-returns/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

const PRICE_COLUMNS: readonly Column<PurchaseReturnLineRow>[] = [
  ["単価", ({ line }) => line.unitPrice.toString(), "number"],
  ["金額(税抜)", ({ line }) => line.amount.toString(), "number"],
];

export const purchaseReturnColumns = (showPrice: boolean): readonly Column<PurchaseReturnLineRow>[] => [
  ["返品番号", ({ document }) => document.number],
  ["返品日", ({ document }) => formatDate(document.returnDate)],
  ["仕入先名", ({ document }) => document.supplier.name],
  ["入荷番号", ({ document }) => document.goodsReceipt.number],
  ["発注番号", ({ document }) => document.goodsReceipt.purchaseOrder.number],
  ["材料コード", ({ line }) => line.goodsReceiptLine.purchaseOrderLine.item?.code ?? ""],
  ["品名", ({ line }) => line.goodsReceiptLine.purchaseOrderLine.name],
  ["返品数", ({ line }) => line.quantity.toString(), "number"],
  ["単位", ({ line }) => line.goodsReceiptLine.purchaseOrderLine.unit],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["返品の理由", ({ document }) => document.reason],
  ["返品後の扱い", ({ document }) => RETURN_HANDLING_LABELS[handlingOf(document)]],
  ["倉庫", ({ document }) => document.warehouse.name],
  ["状態", ({ document }) => (document.cancelledAt ? "取消" : "返品済")],
];
