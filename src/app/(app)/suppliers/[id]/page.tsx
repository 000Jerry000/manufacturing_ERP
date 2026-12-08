import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActiveBadge } from "@/components/common/active-badge";
import { DetailCard, RelatedCard } from "@/components/common/detail-card";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { canViewMaterialCost } from "@/features/items/access";
import { PurchaseOrderStatusBadge } from "@/features/purchase-orders/purchase-order-status";
import { PerformanceCard } from "@/features/supplier-performance/performance-card";
import { removeSupplierAction, setSupplierActiveAction } from "@/features/suppliers/actions";
import { getSupplier, listSupplierMaterials, listSupplierOrders } from "@/features/suppliers/queries";
import { SUPPLIER_CATEGORY_LABELS } from "@/features/suppliers/schema";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "仕入先の詳細" };

export default async function SupplierDetailPage({ params }: PageProps<"/suppliers/[id]">) {
  const user = await requirePermission("suppliers.view");
  const supplier = await findByRouteId(params, getSupplier);
  const materials = user.permissions.has("materials.view")
    ? await listSupplierMaterials(supplier.id)
    : null;
  const orders = user.permissions.has("purchaseOrders.view") ? await listSupplierOrders(supplier.id) : null;

  return (
    <>
      <PageHeader
        title={supplier.name}
        description={supplier.nameKana}
        trail={[{ label: "マスタ管理" }, { label: "仕入先", href: "/suppliers" }]}
        actions={
          user.permissions.has("suppliers.edit") && (
            <MasterActions
              id={supplier.id}
              name={supplier.name}
              isActive={supplier.isActive}
              basePath="/suppliers"
              stopLabel="取引停止"
              stopDescription="材料などの登録画面で選べなくなります。これまでの取引の記録は残り、あとから再開できます。"
              setActive={setSupplierActiveAction}
              remove={removeSupplierAction}
            />
          )
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="基本情報"
          aside={
            <ActiveBadge isActive={supplier.isActive} activeLabel="取引中" inactiveLabel="取引停止" />
          }
          items={[
            ["仕入先コード", supplier.code],
            ["区分", SUPPLIER_CATEGORY_LABELS[supplier.category]],
            ["住所", `〒${supplier.postalCode}\n${supplier.address}`],
            ["電話番号", supplier.phone],
            ["FAX番号", supplier.fax],
            ["先方担当者", [supplier.contactDepartment, supplier.contactName].filter(Boolean).join(" ")],
            ["メールアドレス", supplier.email],
            ["備考", supplier.notes],
            ["最終更新", formatDateTime(supplier.updatedAt)],
          ]}
        />
        <div className="space-y-5">
          <DetailCard
            title="取引条件"
            items={[
              ["支払条件", formatPaymentTerms(supplier)],
              ["インボイス登録番号", supplier.invoiceRegistrationNumber || "未登録(免税事業者など)"],
            ]}
          />
          {user.permissions.has("purchaseOrders.view") && (
            <PerformanceCard supplierId={supplier.id} showPrice={canViewMaterialCost(user.permissions)} />
          )}
          {orders && (
            <RelatedCard
              title="最近の発注"
              emptyText="この仕入先への発注はありません。"
              aside={
                user.permissions.has("purchaseOrders.edit") &&
                supplier.isActive && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/purchase-orders/new?supplier=${supplier.id}`}>
                      <Plus />
                      発注を登録
                    </Link>
                  </Button>
                )
              }
              rows={orders.map((order) => ({
                id: order.id,
                href: `/purchase-orders/${order.id}`,
                code: order.number,
                name: formatDate(order.orderDate),
                note: <PurchaseOrderStatusBadge order={order} />,
              }))}
            />
          )}
          {materials && (
            <RelatedCard
              title={`この仕入先から購入する材料(${materials.length}件)`}
              emptyText="この仕入先を標準の仕入先にした材料はありません。"
              rows={materials.map((material) => ({
                id: material.itemId,
                href: `/materials/${material.itemId}`,
                code: material.item.code,
                name: material.item.name,
                note: material.item.isActive ? material.grade : "使用停止",
              }))}
            />
          )}
        </div>
      </div>
    </>
  );
}
