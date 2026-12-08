import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import { getLot, listLotShipments, listLotSources, listLotUses } from "@/features/inventory/lot-queries";
import { movementTableColumns } from "@/features/inventory/movement-cells";
import { formatDate, formatDecimal } from "@/lib/format";
import { sum } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "ロットの詳細" };

export default async function LotDetailPage({ params }: PageProps<"/inventory/lots/[id]">) {
  const { permissions } = await requirePermission("inventory.view");
  const lot = await findByRouteId(params, getLot);
  const { item, productionOrder: production } = lot;
  const order = production?.salesOrderLine?.salesOrder;
  const [sources, uses, shipments] = await Promise.all([
    production ? listLotSources(production.id) : [],
    listLotUses(lot.id),
    listLotShipments(lot.id),
  ]);

  return (
    <>
      <PageHeader
        title={lot.number}
        description={`${item.code} ${item.name}`}
        trail={[
          { label: "在庫管理" },
          { label: "在庫照会", href: "/inventory" },
          { label: "製品の在庫", href: "/inventory/products" },
        ]}
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="ロットの内容"
          items={[
            [
              "製品",
              <RelatedLink key="item" href={`/inventory/${item.id}`} allowed>
                {item.code} {item.name}
              </RelatedLink>,
            ],
            ["区分", item.product?.category.name],
            ["製造日", formatDate(lot.producedOn)],
            [
              "製造指示",
              production && (
                <RelatedLink
                  href={`/production-orders/${production.id}`}
                  allowed={permissions.has("productionOrders.view")}
                >
                  {production.number}
                </RelatedLink>
              ),
            ],
            ["担当部署", production?.department?.name],
            [
              "受注",
              order && (
                <RelatedLink href={`/sales-orders/${order.id}`} allowed={permissions.has("salesOrders.view")}>
                  {order.number} {order.customer.name}
                </RelatedLink>
              ),
            ],
            [
              "検査",
              production && production.inspections.length > 0 && (
                <span className="flex flex-wrap gap-x-4 gap-y-1">
                  {production.inspections.map((row) => (
                    <RelatedLink
                      key={row.id}
                      href={`/inspections/${row.id}`}
                      allowed={permissions.has("inspections.view")}
                    >
                      {row.number}({INSPECTION_TYPE_LABELS[row.type]})
                    </RelatedLink>
                  ))}
                </span>
              ),
            ],
            ["備考", lot.notes],
          ]}
        />
        <TableCard
          title="いまの在庫"
          aside={
            <span className="text-sm">
              合計 <Quantity value={sum(lot.balances.map((row) => row.quantity))} unit={item.unit} className="font-bold" />
            </span>
          }
          rows={lot.balances}
          rowKey={(row) => row.warehouseId}
          empty="このロットの在庫は残っていません。"
          columns={[
            { label: "倉庫", value: (row) => row.warehouse.name },
            { label: "在庫数", align: "right", value: (row) => <Quantity value={row.quantity} unit={item.unit} /> },
          ]}
        />
      </div>
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-2">
        <TableCard
          title="製造に使った材料と半製品"
          rows={sources}
          rowKey={(row) => row.key}
          empty={production ? "出庫の記録はありません。" : "製造指示のないロットです(繰越や在庫調整で加えたもの)。"}
          columns={[
            {
              label: "品目",
              value: (row) => (
                <RelatedLink href={`/inventory/${row.item.id}`} allowed>
                  <span className="mr-2 tabular-nums">{row.item.code}</span>
                  {row.item.name}
                </RelatedLink>
              ),
            },
            {
              label: "ロット番号",
              value: (row) =>
                row.lot ? (
                  <RelatedLink href={`/inventory/lots/${row.lot.id}`} allowed>
                    {row.lot.number}
                  </RelatedLink>
                ) : (
                  "–"
                ),
            },
            {
              label: "使った数",
              align: "right",
              value: (row) => <Quantity value={row.quantity} unit={row.item.unit} />,
            },
          ]}
        />
        <div className="grid gap-5">
          <TableCard
            title="出荷先"
            rows={shipments}
            rowKey={(row) => row.id}
            empty="出荷の記録はありません。"
            columns={[
              { label: "日付", value: (row) => formatDate(row.date) },
              {
                label: "伝票",
                value: (row) =>
                  row.shipment ? (
                    <RelatedLink href={`/shipments/${row.shipment.id}`} allowed={permissions.has("shipments.view")}>
                      {row.shipment.number}
                    </RelatedLink>
                  ) : (
                    row.sale && (
                      <RelatedLink href={`/sales/${row.sale.id}`} allowed={permissions.has("sales.view")}>
                        {row.sale.number}(返品)
                      </RelatedLink>
                    )
                  ),
              },
              { label: "得意先", value: (row) => row.customer },
              {
                label: "出荷数",
                align: "right",
                value: (row) => <Quantity value={row.quantity} unit={item.unit} />,
              },
            ]}
          />
          <TableCard
            title="使った製造指示"
            rows={uses}
            rowKey={(row) => row.id}
            empty="ほかの製品の製造には使っていません。"
            columns={[
              {
                label: "製造指示",
                value: ({ order: used }) => (
                  <RelatedLink
                    href={`/production-orders/${used.id}`}
                    allowed={permissions.has("productionOrders.view")}
                  >
                    {used.number}
                  </RelatedLink>
                ),
              },
              { label: "製品", value: ({ order: used }) => `${used.item.code} ${used.item.name}` },
              {
                label: "できたロット",
                value: ({ order: used }) =>
                  used.lot ? (
                    <RelatedLink href={`/inventory/lots/${used.lot.id}`} allowed>
                      {used.lot.number}
                    </RelatedLink>
                  ) : (
                    "製造中"
                  ),
              },
              {
                label: "使った数",
                align: "right",
                value: (row) => `${formatDecimal(row.quantity)}${item.unit}`,
              },
            ]}
          />
        </div>
      </div>
      <TableCard
        className="mt-5"
        title={`入出庫の履歴(${lot.movements.length}件)`}
        rows={lot.movements}
        rowKey={(row) => row.id}
        empty="入出庫の履歴はありません。"
        columns={movementTableColumns(permissions, {})}
      />
    </>
  );
}
