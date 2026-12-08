import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedCard, RelatedLink } from "@/components/common/detail-card";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { StockCard } from "@/features/inventory/stock-card";
import { canViewMaterialCost } from "@/features/items/access";
import { removeMaterialAction, setMaterialActiveAction } from "@/features/materials/actions";
import { getMaterial } from "@/features/materials/queries";
import { listWhereUsed } from "@/features/products/queries";
import { purchaseHistoryTableColumns } from "@/features/purchase-history/history-table";
import { listRecentPurchases } from "@/features/purchase-history/queries";
import { getRecommendedReorderPoint } from "@/features/replenishment/queries";
import { formatDateTime, formatDecimal } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "材料の詳細" };

export default async function MaterialDetailPage({ params }: PageProps<"/materials/[id]">) {
  const { permissions } = await requirePermission("materials.view");
  const { item, ...material } = await findByRouteId(params, getMaterial);
  const [usedIn, purchases, recommended] = await Promise.all([
    permissions.has("products.view") ? listWhereUsed(item.id) : null,
    permissions.has("purchaseOrders.view") ? listRecentPurchases(item.id) : null,
    getRecommendedReorderPoint(item),
  ]);
  const quantity = (value: { toString(): string }) => `${formatDecimal(value)}${item.unit}`;

  return (
    <>
      <PageHeader
        title={item.name}
        description={[material.grade, material.dimensions].filter(Boolean).join(" / ")}
        trail={[{ label: "マスタ管理" }, { label: "材料", href: "/materials" }]}
        actions={
          permissions.has("materials.edit") && (
            <MasterActions
              id={item.id}
              name={item.name}
              isActive={item.isActive}
              basePath="/materials"
              stopLabel="使用停止"
              stopDescription="製品の構成に新しく追加できなくなります。登録済みの構成はそのまま残り、あとから再開できます。"
              setActive={setMaterialActiveAction}
              remove={removeMaterialAction}
            />
          )
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="基本情報"
          aside={<ActiveBadge isActive={item.isActive} activeLabel="使用中" inactiveLabel="使用停止" />}
          items={[
            ["材料コード", item.code],
            ["区分", material.category.name],
            ["材質", material.grade],
            ["形状・寸法", material.dimensions],
            ["単位", item.unit],
            ["備考", item.notes],
            ["最終更新", formatDateTime(item.updatedAt)],
          ]}
        />
        <div className="space-y-5">
          <DetailCard
            title="調達・在庫"
            items={[
              [
                "標準仕入先",
                material.defaultSupplier && (
                  <RelatedLink
                    href={`/suppliers/${material.defaultSupplier.id}`}
                    allowed={permissions.has("suppliers.view")}
                  >
                    {material.defaultSupplier.name}
                  </RelatedLink>
                ),
              ],
              ...(canViewMaterialCost(permissions)
                ? [["標準仕入単価", `${formatDecimal(item.standardCost)}円/${item.unit}(税抜)`] as const]
                : []),
              ["発注単位", quantity(material.orderLot)],
              ["調達日数", `${item.leadTimeDays}日`],
              ["安全在庫", quantity(item.safetyStock)],
              [
                "発注点",
                `${quantity(material.reorderPoint)}\n直近${recommended.days}日に使った数(${quantity(recommended.used)})から計算した目安: ${quantity(recommended.value)}`,
              ],
            ]}
          />
          {permissions.has("inventory.view") && (
            <StockCard
              itemId={item.id}
              canOrder={item.isActive && permissions.has("purchaseOrders.edit")}
              canRequest={item.isActive && permissions.has("purchaseRequests.edit")}
            />
          )}
          {usedIn && (
            <RelatedCard
              title={`この材料を使う製品(${usedIn.length}件)`}
              emptyText="この材料を構成に含む製品はありません。"
              rows={usedIn.map(({ product, quantity }) => ({
                id: product.itemId,
                href: `/products/${product.itemId}`,
                code: product.item.code,
                name: product.item.name,
                note: `${formatDecimal(quantity)}${item.unit}`,
              }))}
            />
          )}
        </div>
      </div>
      {purchases && (
        <TableCard
          className="mt-5"
          title="最近の仕入"
          aside={
            <RelatedLink href={`/purchase-history?q=${encodeURIComponent(item.code)}`} allowed>
              すべての履歴
            </RelatedLink>
          }
          rows={purchases}
          rowKey={(row) => row.id}
          empty="この材料の仕入はありません。"
          columns={purchaseHistoryTableColumns(permissions, { showItem: false })}
        />
      )}
    </>
  );
}
