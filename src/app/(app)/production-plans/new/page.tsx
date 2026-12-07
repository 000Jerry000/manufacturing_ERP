import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { loadCalendar } from "@/features/calendar/service";
import { getPositions } from "@/features/inventory/positions";
import { PlanForm } from "@/features/production/plan-form";
import { getOrderLineForPlan } from "@/features/production/queries";
import type { ProductionPlanFormValues } from "@/features/production/schema";
import { businessToday, toIsoDate } from "@/lib/format";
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
  const defaultValues: ProductionPlanFormValues = {
    itemId: item?.id ?? "",
    salesOrderLineId: line?.id ?? "",
    quantity: (line?.unplanned ?? position?.shortage)?.toString() ?? "",
    dueDate,
    schedule: "BACKWARD",
    baseDate: dueDate,
    priority: "NORMAL",
    notes: "",
  };

  return (
    <>
      <PageHeader
        title="生産計画の作成"
        description={
          line
            ? `受注 ${line.salesOrder.number}(${line.salesOrder.customer.name}、納期 ${toIsoDate(line.dueDate).replaceAll("-", "/")})のための生産です。`
            : "在庫の補充や、半製品の生産を計画します。"
        }
        trail={[{ label: "生産管理" }, { label: "生産計画", href: "/production-plans" }]}
      />
      <PlanForm
        defaultValues={defaultValues}
        item={item ? { id: item.id, code: item.code, name: item.name, unit: item.unit } : null}
        isItemFixed={Boolean(line)}
        today={today}
      />
    </>
  );
}
