import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { DetailCard, RelatedCard, RelatedLink } from "@/components/common/detail-card";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { StockCard } from "@/features/inventory/stock-card";
import { canViewProductCost, canViewSalesPrice } from "@/features/items/access";
import { removeProductAction, setProductActiveAction } from "@/features/products/actions";
import { BomCard } from "@/features/products/bom-card";
import { getProduct, listBomLines, listWhereUsed } from "@/features/products/queries";
import { RoutingCard } from "@/features/products/routing-card";
import { listRoutingSteps } from "@/features/products/routing-service";
import { PRODUCT_CATEGORY_LABELS } from "@/features/products/schema";
import { formatDateTime, formatDecimal } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "製品の詳細" };

export default async function ProductDetailPage({ params }: PageProps<"/products/[id]">) {
  const { permissions } = await requirePermission("products.view");
  const { item, ...product } = await findByRouteId(params, getProduct);
  const [lines, usedIn, steps] = await Promise.all([
    listBomLines(item.id),
    listWhereUsed(item.id),
    listRoutingSteps(db, item.id),
  ]);
  const showPrice = canViewSalesPrice(permissions);
  const showCost = canViewProductCost(permissions);
  const perUnit = (value: { toString(): string }) => `${formatDecimal(value)}円/${item.unit}`;

  return (
    <>
      <PageHeader
        title={item.name}
        description={
          product.drawingNumber &&
          `図番 ${product.drawingNumber}${product.revision && `(改訂${product.revision})`}`
        }
        trail={[{ label: "マスタ管理" }, { label: "製品", href: "/products" }]}
        actions={
          permissions.has("products.edit") && (
            <MasterActions
              id={item.id}
              name={item.name}
              isActive={item.isActive}
              basePath="/products"
              stopLabel="使用停止"
              stopDescription="ほかの製品の構成に新しく追加できなくなります。登録内容は残り、あとから再開できます。"
              setActive={setProductActiveAction}
              remove={removeProductAction}
            />
          )
        }
      />
      <div className="space-y-5">
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <DetailCard
            title="基本情報"
            aside={<ActiveBadge isActive={item.isActive} activeLabel="使用中" inactiveLabel="使用停止" />}
            items={[
              ["製品コード", item.code],
              ["区分", PRODUCT_CATEGORY_LABELS[product.category]],
              [
                "得意先",
                product.customer && (
                  <RelatedLink
                    href={`/customers/${product.customer.id}`}
                    allowed={permissions.has("customers.view")}
                  >
                    {product.customer.name}
                  </RelatedLink>
                ),
              ],
              ["単位", item.unit],
              ["備考", item.notes],
              ["最終更新", formatDateTime(item.updatedAt)],
            ]}
          />
          <div className="space-y-5">
            <DetailCard
              title={showCost || showPrice ? "価格・製造" : "製造・在庫"}
              items={[
                ...(showPrice
                  ? [["標準販売単価", `${perUnit(product.standardPrice)}(税抜)`] as const]
                  : []),
                ...(showCost ? [["標準原価", perUnit(item.standardCost)] as const] : []),
                ["製造日数", `${item.leadTimeDays}日`],
                ["安全在庫", `${formatDecimal(item.safetyStock)}${item.unit}`],
              ]}
            />
            {permissions.has("inventory.view") && (
              <StockCard itemId={item.id} canPlan={item.isActive && permissions.has("productionPlans.edit")} />
            )}
          </div>
        </div>
        <BomCard
          productId={item.id}
          productUnit={item.unit}
          lines={lines}
          canEdit={permissions.has("products.edit")}
          canViewMaterials={permissions.has("materials.view")}
          showCost={showCost}
        />
        <RoutingCard
          productId={item.id}
          productUnit={item.unit}
          steps={steps}
          canEdit={permissions.has("products.edit")}
          showCost={showCost}
        />
        {usedIn.length > 0 && (
          <RelatedCard
            title={`この製品を部材として使う製品(${usedIn.length}件)`}
            emptyText=""
            rows={usedIn.map(({ product: parent, quantity }) => ({
              id: parent.itemId,
              href: `/products/${parent.itemId}`,
              code: parent.item.code,
              name: parent.item.name,
              note: `${formatDecimal(quantity)}${item.unit}`,
            }))}
          />
        )}
      </div>
    </>
  );
}
