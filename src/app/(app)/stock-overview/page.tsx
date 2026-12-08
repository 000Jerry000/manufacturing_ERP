import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { DueDate } from "@/components/common/due-date";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { RankedBars } from "@/components/common/ranked-bars";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { StatusBadge } from "@/components/common/status-badge";
import { SignedQuantity } from "@/features/inventory/movement-cells";
import { getStockOverview } from "@/features/inventory/overview";
import type { ItemPosition } from "@/features/inventory/positions";
import { MOVEMENT_TYPE_LABELS } from "@/features/inventory/schema";
import { StockStatus } from "@/features/inventory/stock-status";
import { canViewMaterialCost, canViewProductCost } from "@/features/items/access";
import { businessToday, formatDate, formatYen } from "@/lib/format";
import { isOverdue } from "@/lib/line-progress";
import { percentOf } from "@/lib/money";
import { hrefIf } from "@/lib/permissions";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "在庫の概況" };

const itemColumn = {
  label: "品目",
  className: "max-w-64 truncate",
  value: (row: ItemPosition) => (
    <RelatedLink href={`/inventory/${row.itemId}`} allowed>
      <span className="mr-2 tabular-nums">{row.code}</span>
      {row.name}
    </RelatedLink>
  ),
};

const quantityColumn = (label: string, value: (row: ItemPosition) => ItemPosition["onHand"]) => ({
  label,
  align: "right" as const,
  value: (row: ItemPosition) => <Quantity value={value(row)} unit={row.unit} />,
});

const needDateColumn = {
  label: "使い始める日",
  value: (row: ItemPosition) => (row.needDate ? formatDate(row.needDate) : "–"),
};

function MoreLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="text-sm whitespace-nowrap text-primary hover:underline">
      {children}
    </Link>
  );
}

export default async function StockOverviewPage() {
  const { permissions } = await requirePermission("inventory.view");
  const overview = await getStockOverview(permissions);
  const { values, short, low, reserved, products, expected } = overview;
  const today = businessToday();
  const canRequest = permissions.has("purchaseRequests.view");
  const showMaterial = canViewMaterialCost(permissions);
  const showProduct = canViewProductCost(permissions);
  const total = values && values.material.add(values.product);

  return (
    <>
      <PageHeader
        title="在庫の概況"
        description="在庫の金額、不足や手配が必要な品目、入荷の予定、最近の入出庫をまとめて確認します。"
        trail={[{ label: "在庫管理" }]}
      />
      <StatTiles
        stats={[
          total
            ? {
                label: showMaterial && showProduct ? "在庫金額" : showMaterial ? "材料の在庫金額" : "製品の在庫金額",
                value: formatYen(total),
                note:
                  showMaterial && showProduct
                    ? `材料 ${formatYen(values.material)} / 製品 ${formatYen(values.product)}`
                    : "移動平均による評価額",
                href: `/inventory?status=STOCKED${showMaterial && showProduct ? "" : `&type=${showMaterial ? "MATERIAL" : "PRODUCT"}`}`,
              }
            : { label: "在庫のある品目", value: `${overview.stockedCount}品目`, href: "/inventory?status=STOCKED" },
          {
            label: "不足している品目",
            value: `${short.count}品目`,
            note: "見込みが安全在庫を下回る",
            href: "/inventory?status=SHORT",
            alert: short.count > 0,
          },
          {
            label: "手配が必要な材料",
            value: `${overview.needsReorderCount}品目`,
            note: "見込みが発注点を下回る(不足を含む)",
            href: "/inventory/materials?status=REORDER",
          },
          expected && {
            label: "入荷待ち",
            value: `${expected.total}件`,
            note: expected.late > 0 ? `納期遅れ ${expected.late}件` : "納期遅れはありません",
            href: "/goods-receipts/expected",
            alert: expected.late > 0,
          },
        ]}
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="grid min-w-0 gap-5">
          {values && total && (
            <SectionCard title="区分ごとの在庫金額" aside={<MoreLink href="/inventory">在庫一覧</MoreLink>}>
              <RankedBars
                empty="在庫はありません。"
                bars={values.categories.map((row) => ({
                  key: row.key,
                  label: row.label,
                  value: row.value.toNumber(),
                  display: formatYen(row.value),
                }))}
              />
            </SectionCard>
          )}
          <TableCard
            title={`不足している品目(${short.count})`}
            aside={<MoreLink href="/inventory?status=SHORT">すべて見る</MoreLink>}
            rows={short.rows}
            rowKey={(row) => row.itemId}
            empty="不足している品目はありません。"
            columns={[
              itemColumn,
              quantityColumn("見込み", (row) => row.projected),
              needDateColumn,
              { label: "状態", value: (row) => <StockStatus position={row} /> },
            ]}
          />
          {expected && (
            <TableCard
              title={`入荷待ち(${expected.total})`}
              aside={<MoreLink href="/goods-receipts/expected">入荷予定をすべて見る</MoreLink>}
              rows={expected.rows}
              rowKey={(line) => line.id}
              empty="入荷を待っている発注はありません。"
              columns={[
                {
                  label: "納期",
                  value: (line) => <DueDate date={line.dueDate} isLate={isOverdue(line.dueDate, today)} />,
                },
                {
                  label: "発注番号",
                  value: (line) => (
                    <RelatedLink
                      href={`/purchase-orders/${line.purchaseOrder.id}`}
                      allowed={permissions.has("purchaseOrders.view")}
                    >
                      {line.purchaseOrder.number}
                    </RelatedLink>
                  ),
                },
                { label: "仕入先", className: "max-w-36 truncate", value: (line) => line.purchaseOrder.supplier.name },
                { label: "品名", className: "max-w-36 truncate", value: (line) => line.name },
                {
                  label: "発注残",
                  align: "right",
                  value: (line) => <Quantity value={line.quantity.sub(line.receivedQuantity)} unit={line.unit} />,
                },
              ]}
            />
          )}
        </div>
        <div className="grid min-w-0 gap-5">
          {values && total && (
            <SectionCard title="倉庫ごとの在庫金額" aside={<MoreLink href="/inventory/warehouses">倉庫</MoreLink>}>
              <RankedBars
                empty="在庫はありません。"
                bars={values.warehouses.map((row) => ({
                  key: row.key,
                  label: `${row.label}(${percentOf(row.value, total)?.toFixed(1) ?? 0}%)`,
                  value: row.value.toNumber(),
                  display: formatYen(row.value),
                  href: `/inventory/warehouses/${row.key}`,
                }))}
              />
            </SectionCard>
          )}
          <TableCard
            title={`発注点を下回った材料(${low.count})`}
            aside={
              canRequest ? (
                <MoreLink href="/purchase-requests/suggestions">手配の提案</MoreLink>
              ) : (
                <MoreLink href="/inventory/materials?status=REORDER">すべて見る</MoreLink>
              )
            }
            rows={low.rows}
            rowKey={(row) => row.itemId}
            empty="不足する前に手配が必要な材料はありません。"
            columns={[
              itemColumn,
              quantityColumn("手持ち", (row) => row.onHand),
              quantityColumn("見込み", (row) => row.projected),
              quantityColumn("発注点", (row) => row.reorderPoint),
            ]}
          />
          <TableCard
            title={`製造に引き当てた材料(${reserved.count})`}
            aside={
              hrefIf(permissions, "productionPlans.view", "/production-plans/requirements") && (
                <MoreLink href="/production-plans/requirements">材料と半製品の所要</MoreLink>
              )
            }
            rows={reserved.rows}
            rowKey={(row) => row.itemId}
            empty="製造に引き当てた材料はありません。"
            columns={[
              itemColumn,
              quantityColumn("引当", (row) => row.allocated),
              quantityColumn("手持ち", (row) => row.onHand),
              needDateColumn,
              {
                label: "在庫",
                value: (row) =>
                  row.available.isNegative() ? (
                    <StatusBadge tone="warning">入荷待ち</StatusBadge>
                  ) : (
                    <StatusBadge tone="success">確保済</StatusBadge>
                  ),
              },
            ]}
          />
          <TableCard
            title={`製品の在庫(${products.count})`}
            aside={<MoreLink href="/inventory/products">ロットごとに見る</MoreLink>}
            rows={products.rows}
            rowKey={(row) => row.itemId}
            empty="製品の在庫はありません。"
            columns={[
              itemColumn,
              quantityColumn("手持ち", (row) => row.onHand),
              quantityColumn("引当", (row) => row.allocated),
              quantityColumn("使える在庫", (row) => row.available),
            ]}
          />
          <TableCard
            title="最近の入出庫"
            aside={<MoreLink href="/inventory/movements">履歴をすべて見る</MoreLink>}
            rows={overview.movements}
            rowKey={(row) => row.id}
            empty="入出庫の記録はありません。"
            columns={[
              { label: "日付", value: (row) => formatDate(row.movedOn) },
              { label: "区分", value: (row) => MOVEMENT_TYPE_LABELS[row.type] + (row.reversesId ? "(取消)" : "") },
              {
                label: "品目",
                className: "max-w-52 truncate",
                value: (row) => (
                  <RelatedLink href={`/inventory/${row.item.id}`} allowed>
                    <span className="mr-2 tabular-nums">{row.item.code}</span>
                    {row.item.name}
                  </RelatedLink>
                ),
              },
              {
                label: "数量",
                align: "right",
                value: (row) => <SignedQuantity value={row.quantity} unit={row.item.unit} />,
              },
              { label: "倉庫", value: (row) => row.warehouse.name },
            ]}
          />
        </div>
      </div>
    </>
  );
}
