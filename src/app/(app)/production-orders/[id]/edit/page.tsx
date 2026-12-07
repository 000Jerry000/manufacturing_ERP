import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { listDepartments } from "@/features/departments/service";
import { PlanForm } from "@/features/production/plan-form";
import { getProductionOrder } from "@/features/production/queries";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday, toIsoDate } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "生産計画の変更" };

export default async function EditProductionOrderPage({ params }: PageProps<"/production-orders/[id]/edit">) {
  await requirePermission("productionPlans.edit");
  const order = await findByRouteId(params, getProductionOrder);
  if (order.status !== "PLANNED") redirect(`/production-orders/${order.id}`);
  return (
    <>
      <PageHeader
        title="生産計画の変更"
        description="保存すると、最新の部品構成と工程で計画を作り直します。"
        trail={[
          { label: "生産管理" },
          { label: "製造指示", href: "/production-orders" },
          { label: order.number, href: `/production-orders/${order.id}` },
        ]}
      />
      <PlanForm
        editing={{ id: order.id, version: order.version }}
        item={{ id: order.item.id, code: order.item.code, name: order.item.name, unit: order.item.unit }}
        departments={await listDepartments()}
        manager={order.manager}
        isItemFixed
        today={businessToday()}
        defaultValues={{
          itemId: order.itemId,
          salesOrderLineId: order.salesOrderLineId ?? "",
          quantity: order.quantity.toString(),
          dueDate: toIsoDate(order.dueDate),
          schedule: "BACKWARD",
          baseDate: toIsoDate(order.plannedEnd),
          priority: order.priority,
          departmentId: order.departmentId ?? NOT_SELECTED,
          managerId: order.managerId ?? "",
          notes: order.notes,
        }}
      />
    </>
  );
}
