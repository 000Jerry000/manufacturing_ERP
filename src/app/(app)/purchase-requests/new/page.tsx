import type { Metadata } from "next";
import { z } from "zod";
import { PageHeader } from "@/components/common/page-header";
import { loadCalendar } from "@/features/calendar/service";
import { listDepartments } from "@/features/departments/service";
import { canViewMaterialCost } from "@/features/items/access";
import { toPurchaseItemOption } from "@/features/lookup/options";
import { PurchaseRequestForm } from "@/features/purchase-requests/purchase-request-form";
import { EMPTY_LINE } from "@/lib/document-lines";
import { NOT_SELECTED } from "@/lib/fields";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "購買依頼の登録" };

export default async function NewPurchaseRequestPage({ searchParams }: PageProps<"/purchase-requests/new">) {
  const user = await requirePermission("purchaseRequests.edit");
  const itemId = z.uuid().safeParse((await searchParams).item);
  const showPrice = canViewMaterialCost(user.permissions);
  const [departments, account, material, calendar] = await Promise.all([
    listDepartments(),
    db.user.findUnique({ where: { id: user.id }, include: { employee: true } }),
    itemId.success
      ? db.material.findFirst({
          where: { itemId: itemId.data, item: { isActive: true } },
          include: { item: true, defaultSupplier: true },
        })
      : null,
    loadCalendar(db),
  ]);
  const item = material && toPurchaseItemOption(material, showPrice);
  const today = businessToday();

  return (
    <>
      <PageHeader
        title="購買依頼の登録"
        trail={[{ label: "購買管理" }, { label: "購買依頼", href: "/purchase-requests" }]}
      />
      <PurchaseRequestForm
        departments={departments}
        items={item ? [item] : []}
        suppliers={item?.supplier ? [item.supplier] : []}
        showPrice={showPrice}
        defaultValues={{
          requestDate: today,
          departmentId: account?.employee?.departmentId ?? NOT_SELECTED,
          purpose: "",
          notes: "",
          lines: [
            {
              ...EMPTY_LINE,
              unit: "個" as const,
              supplierId: item?.supplier?.id ?? "",
              ...(item && {
                itemId: item.id,
                name: item.name,
                specification: item.specification,
                unit: item.unit as "個",
                unitPrice: item.unitPrice,
                quantity: material.orderLot.isZero() ? "1" : material.orderLot.toString(),
                dueDate: calendar.shift(today, material.item.leadTimeDays),
              }),
            },
          ],
        }}
      />
    </>
  );
}
