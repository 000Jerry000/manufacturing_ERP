import { MapPin } from "lucide-react";
import type { Metadata } from "next";
import { ActionButton } from "@/components/common/action-button";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { movementTableColumns } from "@/features/inventory/movement-cells";
import { getPositions } from "@/features/inventory/positions";
import {
  ITEM_MOVEMENT_LIMIT,
  getInventoryItem,
  listActiveWarehouses,
  listUpcoming,
} from "@/features/inventory/queries";
import { StockActions } from "@/features/inventory/stock-actions";
import { listLotStock } from "@/features/inventory/stock-queries";
import { StockStatus } from "@/features/inventory/stock-status";
import { canViewStockCost } from "@/features/items/access";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { setItemLocationAction } from "@/features/locations/actions";
import { listLocationOptions } from "@/features/locations/queries";
import { materialSpecification } from "@/features/lookup/options";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday, formatDate, formatDecimal, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "在庫の詳細" };

export default async function InventoryItemPage({ params }: PageProps<"/inventory/[id]">) {
  const { permissions } = await requirePermission("inventory.view");
  const item = await findByRouteId(params, getInventoryItem);
  const [position] = await getPositions(db, { itemIds: [item.id] });
  const isMaterial = item.type === "MATERIAL";
  const [upcoming, warehouses, locations, lots] = await Promise.all([
    listUpcoming(item.id),
    listActiveWarehouses(),
    listLocationOptions(),
    isMaterial ? null : listLotStock(db, permissions, item.id),
  ]);
  const canEdit = permissions.has("inventory.edit");
  const showCost = canViewStockCost(permissions, item.type);
  const { onHand, unitCost } = position!;
  const balances = item.stockBalances.filter((row) => !row.quantity.isZero());
  // 在庫がなくても、置き場を決めてある倉庫は表示する
  const places = warehouses
    .map((warehouse) => ({
      warehouse,
      quantity: balances.find((row) => row.warehouseId === warehouse.id)?.quantity ?? 0,
      location: item.locations.find((row) => row.warehouseId === warehouse.id)?.location ?? null,
      options: locations.get(warehouse.id) ?? [],
    }))
    .filter((row) => row.quantity !== 0 || row.location || row.warehouse.defaultItemType === item.type);
  const quantity = (value: { toString(): string }) => `${formatDecimal(value)}${item.unit}`;

  return (
    <>
      <PageHeader
        title={item.name}
        description={item.code}
        badge={<StockStatus position={position!} />}
        trail={[{ label: "在庫管理" }, { label: "在庫照会", href: "/inventory" }]}
        actions={
          canEdit && (
            <StockActions
              itemId={item.id}
              unit={item.unit}
              today={businessToday()}
              stocked={balances.map((row) => ({ value: row.warehouseId, label: row.warehouse.name }))}
              warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
              lots={
                lots?.map((row) => ({
                  value: row.lot.id,
                  label: `${row.lot.number}(${row.warehouse.name} ${quantity(row.quantity)})`,
                })) ?? null
              }
            />
          )
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="在庫の見通し"
          items={[
            ["手持ち", quantity(onHand)],
            ["引当", quantity(position!.allocated)],
            ["使える在庫", quantity(position!.available)],
            ["計画中の所要", quantity(position!.planned)],
            ...(isMaterial
              ? ([
                  ["発注残", quantity(position!.onOrder)],
                  ["購買を依頼中", quantity(position!.requested)],
                ] as const)
              : ([["製造中", quantity(position!.inProduction)]] as const)),
            ["予定を反映した数", quantity(position!.projected)],
            ["安全在庫", quantity(position!.safetyStock)],
            ...(isMaterial ? ([["発注点", quantity(position!.reorderPoint)]] as const) : []),
          ]}
        />
        <div className="grid gap-5">
          <DetailCard
            title="品目"
            items={[
              [
                ITEM_TYPE_LABELS[item.type],
                <RelatedLink
                  key="item"
                  href={`/${isMaterial ? "materials" : "products"}/${item.id}`}
                  allowed={permissions.has(isMaterial ? "materials.view" : "products.view")}
                >
                  {item.code} {item.name}
                </RelatedLink>,
              ],
              ["区分", (item.material ?? item.product)?.category.name],
              [
                isMaterial ? "材質・仕様" : "図番",
                item.material ? materialSpecification(item.material) : item.product?.drawingNumber,
              ],
              ...(showCost
                ? ([
                    ["評価単価", `${formatDecimal(unitCost.toDecimalPlaces(2))}円/${item.unit}(移動平均)`],
                    ["在庫金額", formatYen(onHand.mul(unitCost).toDecimalPlaces(0))],
                  ] as const)
                : []),
            ]}
          />
          <TableCard
            title="倉庫ごとの在庫"
            rows={places}
            rowKey={(row) => row.warehouse.id}
            empty="在庫はありません。"
            columns={[
              { label: "倉庫", value: (row) => row.warehouse.name },
              { label: "棚番", value: (row) => row.location?.code ?? "未設定" },
              {
                label: "在庫数",
                align: "right",
                value: (row) => <Quantity value={row.quantity} unit={item.unit} />,
              },
              canEdit && {
                label: "置き場",
                align: "right",
                value: (row) =>
                  row.options.length > 0 && (
                    <ActionButton
                      action={setItemLocationAction}
                      input={{ itemId: item.id, warehouseId: row.warehouse.id }}
                      size="sm"
                      success="置き場を変更しました"
                      dialog={{
                        title: "置き場の変更",
                        description: `${row.warehouse.name}で、この品目を置く棚番を選びます。在庫数は変わりません。`,
                        confirmLabel: "変更を保存",
                        fields: [
                          {
                            name: "locationId",
                            label: "棚番",
                            type: "select",
                            defaultValue: row.location?.id ?? NOT_SELECTED,
                            options: [
                              { value: NOT_SELECTED, label: "未設定" },
                              ...row.options.map((option) => ({
                                value: option.id,
                                label: [option.code, option.name].filter(Boolean).join(" "),
                              })),
                            ],
                          },
                        ],
                      }}
                    >
                      <MapPin />
                      変更
                    </ActionButton>
                  ),
              },
            ]}
          />
        </div>
      </div>
      {lots && (
        <TableCard
          className="mt-5"
          title={`ロットごとの在庫(${lots.length}件)`}
          rows={lots}
          rowKey={(row) => `${row.lot.id}:${row.warehouse.id}`}
          empty="在庫はありません。"
          columns={[
            {
              label: "ロット番号",
              value: ({ lot }) => (
                <RelatedLink href={`/inventory/lots/${lot.id}`} allowed>
                  {lot.number}
                </RelatedLink>
              ),
            },
            { label: "製造日", value: ({ lot }) => formatDate(lot.producedOn) },
            { label: "倉庫", value: (row) => row.warehouse.name },
            {
              label: "手持ち",
              align: "right",
              value: (row) => <Quantity value={row.quantity} unit={item.unit} className="font-bold" />,
            },
            { label: "引当", align: "right", value: (row) => <Quantity value={row.reserved} unit={item.unit} /> },
            {
              label: "使える在庫",
              align: "right",
              value: (row) => <Quantity value={row.available} unit={item.unit} />,
            },
            {
              label: "製造指示",
              value: ({ lot }) =>
                lot.productionOrder ? (
                  <RelatedLink
                    href={`/production-orders/${lot.productionOrder.id}`}
                    allowed={permissions.has("productionOrders.view")}
                  >
                    {lot.productionOrder.number}
                  </RelatedLink>
                ) : (
                  "–"
                ),
            },
          ]}
        />
      )}
      <TableCard
        className="mt-5"
        title="入出庫の予定"
        rows={upcoming}
        rowKey={(row) => row.id}
        empty="入出庫の予定はありません。"
        columns={[
          { label: "予定日", value: (row) => formatDate(row.date) },
          { label: "内容", value: (row) => row.label },
          {
            label: "伝票",
            value: (row) => (
              <RelatedLink href={row.href} allowed={permissions.has(row.permission)}>
                {row.document}
              </RelatedLink>
            ),
          },
          {
            label: "数量",
            align: "right",
            value: (row) => (
              <>
                {row.quantity.isPositive() && "+"}
                <Quantity value={row.quantity} unit={item.unit} />
              </>
            ),
          },
        ]}
      />
      <TableCard
        className="mt-5"
        title={`入出庫の履歴(新しい順に${ITEM_MOVEMENT_LIMIT}件まで)`}
        aside={
          <RelatedLink href={`/inventory/movements?q=${encodeURIComponent(item.code)}`} allowed>
            すべての履歴
          </RelatedLink>
        }
        rows={item.stockMovements}
        rowKey={(row) => row.id}
        empty="入出庫の履歴はありません。"
        columns={movementTableColumns(permissions, { showLot: !isMaterial })}
      />
    </>
  );
}
