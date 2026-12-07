import type { GoodsReceiptLineRow } from "@/features/goods-receipts/queries";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

const PRICE_COLUMNS: readonly Column<GoodsReceiptLineRow>[] = [
  ["単価", ({ line }) => line.unitPrice.toString(), "number"],
  ["金額(税抜)", ({ line }) => line.amount.toString(), "number"],
];

export const goodsReceiptColumns = (showPrice: boolean): readonly Column<GoodsReceiptLineRow>[] => [
  ["入荷番号", ({ receipt }) => receipt.number],
  ["入荷日", ({ receipt }) => formatDate(receipt.receiptDate)],
  ["仕入先名", ({ receipt }) => receipt.supplier.name],
  ["発注番号", ({ receipt }) => receipt.purchaseOrder.number],
  ["納品書番号", ({ receipt }) => receipt.deliveryNoteNumber],
  ["品目コード", ({ line }) => line.purchaseOrderLine.item?.code ?? ""],
  ["品名", ({ line }) => line.purchaseOrderLine.name],
  ["納品数", ({ line }) => line.deliveredQuantity.toString(), "number"],
  ["返品数", ({ line }) => line.rejectedQuantity.toString(), "number"],
  ["受入数", ({ line }) => line.acceptedQuantity.toString(), "number"],
  ["単位", ({ line }) => line.purchaseOrderLine.unit],
  ["返品の理由", ({ line }) => line.rejectReason],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["倉庫", ({ receipt }) => receipt.warehouse.name],
  ["状態", ({ receipt }) => (receipt.cancelledAt ? "取消" : "入荷済")],
];
