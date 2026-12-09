import type { Metadata } from "next";
import { DataList, PrimaryLink } from "@/components/common/data-list";
import { RelatedLink } from "@/components/common/detail-card";
import { listShipments } from "@/features/shipments/queries";
import { SHIPMENT_STATUS, shipmentListSchema } from "@/features/shipments/schema";
import { ShipmentNav } from "@/features/shipments/shipment-nav";
import { ShipmentStatusBadge } from "@/features/shipments/shipment-status";
import { statusFilterOptions } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "出荷" };

export default async function ShipmentsPage({ searchParams }: PageProps<"/shipments">) {
  const { permissions } = await requirePermission("shipments.view");
  const params = shipmentListSchema.parse(await searchParams);
  const { total, rows } = await listShipments(params);

  return (
    <DataList
      title="出荷"
      description="得意先に出荷した製品の記録です。納品書と受領書を印刷できます。"
      path="/shipments"
      params={params}
      total={total}
      rows={rows}
      rowKey={(row) => row.id}
      rowName={(row) => row.number}
      create={permissions.has("shipments.edit") && { href: "/shipments/waiting", label: "出荷を登録" }}
      empty="条件に一致する出荷はありません。検索条件を変えてお試しください。"
      filters={[
        { type: "text", name: "q", label: "出荷番号・受注番号・送り状番号・得意先・品名" },
        { type: "select", name: "status", label: "状態", options: statusFilterOptions(SHIPMENT_STATUS) },
        { type: "date", name: "from", label: "出荷日(から)" },
        { type: "date", name: "to", label: "出荷日(まで)" },
      ]}
      columns={[
        {
          label: "出荷番号",
          sortKey: "number",
          value: (row) => <PrimaryLink href={`/shipments/${row.id}`}>{row.number}</PrimaryLink>,
        },
        { label: "状態", value: (row) => <ShipmentStatusBadge shipment={row} /> },
        { label: "出荷日", sortKey: "shippedOn", value: (row) => formatDate(row.shippedOn) },
        { label: "得意先", value: (row) => row.customer.name },
        {
          label: "受注番号",
          value: (row) => (
            <RelatedLink href={`/sales-orders/${row.salesOrder.id}`} allowed={permissions.has("salesOrders.view")}>
              {row.salesOrder.number}
            </RelatedLink>
          ),
        },
        {
          label: "品名",
          className: "max-w-72 truncate",
          value: (row) =>
            row.lines[0]!.salesOrderLine.name + (row.lines.length > 1 ? ` ほか${row.lines.length - 1}件` : ""),
        },
        { label: "運送会社", value: (row) => row.carrier || "–" },
        { label: "送り状番号", value: (row) => row.trackingNumber || "–" },
      ]}
    >
      <ShipmentNav current="/shipments" />
    </DataList>
  );
}
