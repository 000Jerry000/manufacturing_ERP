import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { purchaseOrderFormProps } from "@/features/purchase-orders/form-values";
import { PurchaseOrderForm } from "@/features/purchase-orders/purchase-order-form";
import { getPurchaseOrder } from "@/features/purchase-orders/queries";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "発注の編集" };

export default async function EditPurchaseOrderPage({ params }: PageProps<"/purchase-orders/[id]/edit">) {
  await requirePermission("purchaseOrders.edit");
  const order = await findByRouteId(params, getPurchaseOrder);
  if (order.status !== "DRAFT") redirect(`/purchase-orders/${order.id}`);
  return (
    <>
      <PageHeader
        title="発注の編集"
        trail={[
          { label: "購買管理" },
          { label: "発注", href: "/purchase-orders" },
          { label: order.number, href: `/purchase-orders/${order.id}` },
        ]}
      />
      <PurchaseOrderForm editing={{ id: order.id, version: order.version }} {...purchaseOrderFormProps(order)} />
    </>
  );
}
