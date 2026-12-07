import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { loadCalendar } from "@/features/calendar/service";
import { listDepartments } from "@/features/departments/service";
import { getPositions } from "@/features/inventory/positions";
import { PlanForm } from "@/features/production/plan-form";
import { getLastAssignment, getOrderLineForPlan } from "@/features/production/queries";
import type { ProductionPlanFormValues } from "@/features/production/schema";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday, formatDecimal, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "生産計画の作成" };

export default async function NewProductionPlanPage({ searchParams }: PageProps<"/production-plans/new">) {
  await requirePermission("productionPlans.edit");
  const params = await searchParams;
  const lineId = z.uuid().safeParse(params.line);
  const itemId = z.uuid().safeParse(params.item);
  const today = businessToday();
  const calendar = await loadCalendar(db);
  const line = lineId.success ? await getOrderLineForPlan(lineId.data) : null;
  const [position] = itemId.success ? await getPositions(db, { itemIds: [itemId.data], type: "PRODUCT" }) : [];
  const item = line ? { ...line.item, unit: line.unit } : position && { ...position, id: position.itemId };

  // 受注は納期の前の稼働日まで、半製品は使い始める前の稼働日までに完成させる
  const deadline = line?.dueDate ?? position?.needDate;
  const dueDate = deadline
    ? calendar.shift(toIsoDate(deadline), -1)
    : calendar.shift(today, item?.leadTimeDays ?? 10);
  const departments = await listDepartments();
  const last = item ? await getLastAssignment(db, item.id) : null;
  const manager = last?.manager?.retirementDate ? null : (last?.manager ?? null);
  const defaultValues: ProductionPlanFormValues = {
    itemId: item?.id ?? "",
    salesOrderLineId: line?.id ?? "",
    quantity: (line?.unplanned ?? position?.shortage)?.toString() ?? "",
    dueDate,
    schedule: "BACKWARD",
    baseDate: dueDate,
    priority: "NORMAL",
    departmentId: last?.departmentId ?? NOT_SELECTED,
    managerId: manager?.id ?? "",
    notes: "",
  };

  return (
    <>
      <PageHeader
        title="生産計画の作成"
        description={
          line
            ? `受注 ${line.salesOrder.number}(${line.salesOrder.customer.name}、納期 ${toIsoDate(line.dueDate).replaceAll("-", "/")})のための生産です。受注数 ${formatDecimal(line.quantity)}${line.unit}のうち、${formatDecimal(line.unplanned)}${line.unit}が未手配です。分けて作るときは、数量を減らして登録してください。`
            : "在庫の補充や、半製品の生産を計画します。"
        }
        trail={[{ label: "生産管理" }, { label: "生産計画", href: "/production-plans" }]}
      />
      <PlanForm
        defaultValues={defaultValues}
        item={item ? { id: item.id, code: item.code, name: item.name, unit: item.unit } : null}
        departments={departments}
        manager={manager && { id: manager.id, code: manager.code, name: manager.name }}
        isItemFixed={Boolean(line)}
        today={today}
      />
    </>
  );
}
