import type { ShipmentLineRow } from "@/features/shipments/queries";
import { SHIPMENT_STATUS, shipmentStatusOf } from "@/features/shipments/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";
import { salesAmount } from "@/lib/money";

const PRICE_COLUMNS: readonly Column<ShipmentLineRow>[] = [
  ["単価", ({ line }) => line.salesOrderLine.unitPrice.toString(), "number"],
  ["値引率(%)", ({ line }) => line.salesOrderLine.discountRate.toString(), "number"],
  ["金額(税抜)", ({ line }) => salesAmount(line.quantity, line.salesOrderLine).toString(), "number"],
];

export const shipmentColumns = (showPrice: boolean): readonly Column<ShipmentLineRow>[] => [
  ["出荷番号", ({ shipment }) => shipment.number],
  ["出荷日", ({ shipment }) => formatDate(shipment.shippedOn)],
  ["得意先コード", ({ shipment }) => shipment.customer.code],
  ["得意先名", ({ shipment }) => shipment.customer.name],
  ["受注番号", ({ shipment }) => shipment.salesOrder.number],
  ["得意先注文番号", ({ shipment }) => shipment.salesOrder.customerOrderNumber],
  ["製品コード", ({ line }) => line.salesOrderLine.item.code],
  ["品名", ({ line }) => line.salesOrderLine.name],
  ["数量", ({ line }) => line.quantity.toString(), "number"],
  ["単位", ({ line }) => line.salesOrderLine.unit],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["倉庫", ({ shipment }) => shipment.warehouse.name],
  ["納入先", ({ shipment }) => shipment.deliveryPlace],
  ["運送会社", ({ shipment }) => shipment.carrier],
  ["送り状番号", ({ shipment }) => shipment.trackingNumber],
  ["検収日", ({ shipment }) => (shipment.acceptedOn ? formatDate(shipment.acceptedOn) : "")],
  ["状態", ({ shipment }) => SHIPMENT_STATUS[shipmentStatusOf(shipment)].label],
];
