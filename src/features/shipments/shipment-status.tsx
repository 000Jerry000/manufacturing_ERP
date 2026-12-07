import { StatusBadge } from "@/components/common/status-badge";
import { SHIPMENT_STATUS, shipmentStatusOf } from "@/features/shipments/schema";

export function ShipmentStatusBadge({ shipment }: { shipment: Parameters<typeof shipmentStatusOf>[0] }) {
  const { label, tone } = SHIPMENT_STATUS[shipmentStatusOf(shipment)];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
