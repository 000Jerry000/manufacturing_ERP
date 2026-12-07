import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { SubNav } from "@/components/common/sub-nav";
import { MaterialForm } from "@/features/production/material-form";
import { materialChoices } from "@/features/production/materials";
import { canMoveMaterials } from "@/features/production/production-actions";
import { getProductionOrder } from "@/features/production/queries";
import { businessToday } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "部材の出庫・戻し" };

export default async function ProductionMaterialsPage({
  params,
  searchParams,
}: PageProps<"/production-orders/[id]/materials">) {
  const user = await requirePermission("productionOrders.view");
  const order = await findByRouteId(params, getProductionOrder);
  const path = `/production-orders/${order.id}`;
  if (!canMoveMaterials(order, user)) redirect(path);

  const isReturn = (await searchParams).direction === "return";
  // 戻しでは、出庫したことのある部材だけを対象にする
  const lines = order.materials.filter((line) => !isReturn || line.issuedQuantity.gt(0));
  const { materials, defaults } = await materialChoices(lines, isReturn ? "RETURN" : "ISSUE");

  return (
    <>
      <PageHeader
        title="部材の出庫・戻し"
        description={`${order.number} ${order.item.name}`}
        trail={[
          { label: "生産管理" },
          { label: "製造指示", href: "/production-orders" },
          { label: order.number, href: path },
        ]}
      />
      <SubNav
        label="部材の出庫と戻しの切り替え"
        current={isReturn ? `${path}/materials?direction=return` : `${path}/materials`}
        items={[
          { href: `${path}/materials`, label: "出庫" },
          order.materials.some((line) => line.issuedQuantity.gt(0)) && {
            href: `${path}/materials?direction=return`,
            label: "戻し",
          },
        ]}
      />
      <MaterialForm
        key={isReturn ? "RETURN" : "ISSUE"}
        materials={materials}
        defaultValues={{
          productionOrderId: order.id,
          direction: isReturn ? "RETURN" : "ISSUE",
          movedOn: businessToday(),
          lines: defaults,
        }}
      />
    </>
  );
}
