import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { listDepartments } from "@/features/departments/service";
import { AssignmentForm } from "@/features/production/assignment-form";
import { getProductionOrder } from "@/features/production/queries";
import { workOrderNumber } from "@/features/production/schema";
import { NOT_SELECTED } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "製造の担当" };

export default async function AssignProductionOrderPage({ params }: PageProps<"/production-orders/[id]/assign">) {
  await requirePermission("productionOrders.edit");
  const order = await findByRouteId(params, getProductionOrder);
  if (order.status === "COMPLETED" || order.status === "CANCELLED") notFound();

  return (
    <>
      <PageHeader
        title="担当の変更"
        description={`${order.number} ${order.item.name}`}
        trail={[
          { label: "生産管理" },
          { label: "製造指示", href: "/production-orders" },
          { label: order.number, href: `/production-orders/${order.id}` },
        ]}
      />
      <AssignmentForm
        order={{ id: order.id, version: order.version }}
        departments={await listDepartments()}
        manager={order.manager}
        operations={order.operations.map((row) => ({
          id: row.id,
          number: workOrderNumber(order.number, row.sequence),
          process: row.process.name,
          period: `${formatDate(row.plannedStart).slice(5)}〜${formatDate(row.plannedEnd).slice(5)}`,
          isOutsourced: row.isOutsourced,
          supplier: row.supplier?.name ?? "",
          assignee: row.assignee,
        }))}
        defaultValues={{
          departmentId: order.departmentId ?? NOT_SELECTED,
          managerId: order.managerId ?? "",
          priority: order.priority,
          notes: order.notes,
          operations: order.operations.map((row) => ({
            operationId: row.id,
            assigneeId: row.assigneeId ?? "",
            notes: row.notes,
          })),
        }}
      />
    </>
  );
}
