import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { salesOrderFormProps } from "@/features/sales-orders/form-values";
import { getSalesOrder } from "@/features/sales-orders/queries";
import { SalesOrderForm } from "@/features/sales-orders/sales-order-form";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "受注の編集" };

export default async function EditSalesOrderPage({ params }: PageProps<"/sales-orders/[id]/edit">) {
  await requirePermission("salesOrders.edit");
  const order = await findByRouteId(params, getSalesOrder);
  if (order.status !== "DRAFT") redirect(`/sales-orders/${order.id}`);
  return (
    <>
      <PageHeader
        title="受注の編集"
        trail={[
          { label: "販売管理" },
          { label: "受注", href: "/sales-orders" },
          { label: order.number, href: `/sales-orders/${order.id}` },
        ]}
      />
      <SalesOrderForm editing={{ id: order.id, version: order.version }} {...salesOrderFormProps(order)} />
    </>
  );
}
