import type { ExpectedLine, GoodsReceiptLineRow } from "@/features/goods-receipts/queries";
import { locationCodeOf } from "@/features/locations/queries";
import { PURCHASE_ORDER_TYPE_LABELS } from "@/features/purchase-orders/schema";
import { returnedQuantityOf } from "@/features/purchase-returns/queries";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

/** 受け入れた材料を置く棚番。材料ではない明細や、棚番を決めていない材料では空文字 */
export const receiptLocationOf = (
  receipt: Pick<GoodsReceiptLineRow["receipt"], "warehouseId">,
  { purchaseOrderLine: { item } }: GoodsReceiptLineRow["line"],
) => (item ? locationCodeOf(item, receipt.warehouseId) : "");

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
  ["受入後の返品数", ({ line }) => returnedQuantityOf(line).toString(), "number"],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["倉庫", ({ receipt }) => receipt.warehouse.name],
  ["棚番", ({ receipt, line }) => receiptLocationOf(receipt, line)],
  ["状態", ({ receipt }) => (receipt.cancelledAt ? "取消" : "入荷済")],
];

export const EXPECTED_LINE_COLUMNS: readonly Column<ExpectedLine>[] = [
  ["納期", (row) => formatDate(row.dueDate)],
  ["発注番号", (row) => row.purchaseOrder.number],
  ["発注日", (row) => formatDate(row.purchaseOrder.orderDate)],
  ["区分", (row) => PURCHASE_ORDER_TYPE_LABELS[row.purchaseOrder.type]],
  ["仕入先コード", (row) => row.purchaseOrder.supplier.code],
  ["仕入先名", (row) => row.purchaseOrder.supplier.name],
  ["品目コード", (row) => row.item?.code ?? ""],
  ["品名", (row) => row.name],
  ["材質・仕様", (row) => row.specification],
  ["発注数", (row) => row.quantity.toString(), "number"],
  ["入荷済", (row) => row.receivedQuantity.toString(), "number"],
  ["発注残", (row) => row.quantity.sub(row.receivedQuantity).toString(), "number"],
  ["単位", (row) => row.unit],
];
