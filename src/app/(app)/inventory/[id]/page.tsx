import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { StatusBadge } from "@/components/common/status-badge";
import { movementTableColumns } from "@/features/inventory/movement-cells";
import { getPositions } from "@/features/inventory/positions";
import {
  ITEM_MOVEMENT_LIMIT,
  getInventoryItem,
  listActiveWarehouses,
  listUpcoming,
} from "@/features/inventory/queries";
import { StockActions } from "@/features/inventory/stock-actions";
import { canViewStockCost } from "@/features/items/access";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { businessToday, formatDate, formatDecimal, formatYen } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "在庫の詳細" };

export default async function InventoryItemPage({ params }: PageProps<"/inventory/[id]">) {
  const { permissions } = await requirePermission("inventory.view");
  const item = await findByRouteId(params, getInventoryItem);
  const [position] = await getPositions(db, { itemIds: [item.id] });
  const upcoming = await listUpcoming(item.id);
  const warehouses = await listActiveWarehouses();
  const isMaterial = item.type === "MATERIAL";
  const showCost = canViewStockCost(permissions, item.type);
  const { onHand, unitCost, shortage } = position!;
  const balances = item.stockBalances.filter((row) => !row.quantity.isZero());
  const quantity = (value: { toString(): string }) => `${formatDecimal(value)}${item.unit}`;

  return (
    <>
      <PageHeader
        title={item.name}
        description={item.code}
        badge={
          shortage.gt(0) ? (
            <StatusBadge tone="danger">{`不足 ${quantity(shortage)}`}</StatusBadge>
          ) : (
            <StatusBadge tone="success">充足</StatusBadge>
          )
        }
        trail={[{ label: "在庫管理" }, { label: "在庫照会", href: "/inventory" }]}
        actions={
          permissions.has("inventory.edit") && (
            <StockActions
              itemId={item.id}
              unit={item.unit}
              today={businessToday()}
              stocked={balances.map((row) => ({ value: row.warehouseId, label: row.warehouse.name }))}
              warehouses={warehouses.map((row) => ({ value: row.id, label: row.name }))}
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
            ["発注残", quantity(position!.onOrder)],
            ["製造中", quantity(position!.inProduction)],
            ["予定を反映した数", quantity(position!.projected)],
            ["安全在庫", quantity(position!.safetyStock)],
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
            rows={balances}
            rowKey={(row) => row.warehouseId}
            empty="在庫はありません。"
            columns={[
              { label: "倉庫", value: (row) => row.warehouse.name },
              {
                label: "在庫数",
                align: "right",
                value: (row) => <Quantity value={row.quantity} unit={item.unit} />,
              },
            ]}
          />
        </div>
      </div>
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
        columns={movementTableColumns(permissions, { showItem: false })}
      />
    </>
  );
}
