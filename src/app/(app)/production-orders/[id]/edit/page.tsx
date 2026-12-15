import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { listDepartments } from "@/features/departments/service";
import { listProcessOptions } from "@/features/process-steps/queries";
import { InstructionForm } from "@/features/production/instruction-form";
import { instructionReferences, instructionSteps } from "@/features/production/instructions";
import { PlanForm } from "@/features/production/plan-form";
import { getProductionOrder } from "@/features/production/queries";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday, toIsoDate } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "指示書の変更" };

export default async function EditProductionOrderPage({ params }: PageProps<"/production-orders/[id]/edit">) {
  const user = await requirePermission("productionPlans.edit");
  const order = await findByRouteId(params, getProductionOrder);
  if (order.status !== "PLANNED") redirect(`/production-orders/${order.id}`);
  const defaultValues = {
    itemId: order.itemId,
    salesOrderLineId: order.salesOrderLineId ?? "",
    quantity: order.quantity.toString(),
    dueDate: toIsoDate(order.dueDate),
    priority: order.priority,
    departmentId: order.departmentId ?? NOT_SELECTED,
    managerId: order.managerId ?? "",
    notes: order.notes,
  };
  if (order.hasOwnSteps) {
    const steps = instructionSteps(order.operations);
    return (
      <>
        <PageHeader
          title="指示書の変更"
          description={`${order.number} ${order.item.name}`}
          trail={[
            { label: "指示書", href: "/production-orders" },
            { label: order.number, href: `/production-orders/${order.id}` },
          ]}
        />
        <InstructionForm
          editing={{ id: order.id, version: order.version }}
          defaultValues={{ ...defaultValues, schedule: "FORWARD", baseDate: toIsoDate(order.plannedStart), steps }}
          product={`${order.item.code} ${order.item.name}`}
          unit={order.item.unit}
          source="この指示書の工程です。保存すると、予定日と見込みの原価を計算し直します。"
          processes={await listProcessOptions()}
          departments={await listDepartments()}
          {...await instructionReferences(db, { steps, managerId: defaultValues.managerId })}
          canRelease={user.permissions.has("productionOrders.approve")}
          cancelHref={`/production-orders/${order.id}`}
          today={businessToday()}
        />
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="指示書の変更"
        description="保存すると、最新の部品構成と工程で計画を作り直します。"
        trail={[
          { label: "指示書", href: "/production-orders" },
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
        defaultValues={{ ...defaultValues, schedule: "BACKWARD", baseDate: toIsoDate(order.plannedEnd) }}
      />
    </>
  );
}
