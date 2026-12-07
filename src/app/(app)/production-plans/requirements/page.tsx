import { CalendarPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { loadCalendar } from "@/features/calendar/service";
import { getPositions, roundUpToLot } from "@/features/inventory/positions";
import { PlanNav } from "@/features/production/plan-nav";
import { ShortageForm } from "@/features/purchase-orders/shortage-form";
import { businessToday, formatDate, toIsoDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "材料と半製品の所要" };

export default async function RequirementsPage() {
  const { permissions } = await requirePermission("productionPlans.view");
  const short = (await getPositions(db)).filter((row) => row.shortage.gt(0));
  const products = short.filter((row) => row.type === "PRODUCT");
  const shortMaterials = short.filter((row) => row.type === "MATERIAL");
  const materials = await db.material.findMany({
    where: { itemId: { in: shortMaterials.map((row) => row.itemId) } },
    include: { defaultSupplier: true },
  });
  const calendar = await loadCalendar(db);
  const today = businessToday();

  const rows = shortMaterials.map((row) => {
    const material = materials.find((item) => item.itemId === row.itemId)!;
    return {
      itemId: row.itemId,
      code: row.code,
      name: row.name,
      unit: row.unit,
      supplier: material.defaultSupplier?.isActive ? material.defaultSupplier.name : null,
      onHand: row.onHand.toString(),
      demand: row.allocated.add(row.planned).toString(),
      onOrder: row.onOrder.toString(),
      safetyStock: row.safetyStock.toString(),
      shortage: row.shortage.toString(),
      suggested: roundUpToLot(row.shortage, material.orderLot).toString(),
      needDate: row.needDate ? formatDate(row.needDate) : "",
      isLate: !!row.needDate && calendar.shift(today, row.leadTimeDays) > toIsoDate(row.needDate),
    };
  });

  return (
    <>
      <PageHeader
        title="生産計画"
        description="生産計画と製造指示に必要な材料と半製品のうち、在庫と発注残では足りないものです。"
        trail={[{ label: "生産管理" }]}
      />
      <PlanNav current="/production-plans/requirements" />
      <ShortageForm rows={rows} canOrder={permissions.has("purchaseOrders.edit")} />
      <TableCard
        className="mt-5"
        title={`不足する製品と半製品(${products.length}件)`}
        rows={products}
        rowKey={(row) => row.itemId}
        empty="不足する製品と半製品はありません。"
        columns={[
          { label: "コード", value: (row) => row.code },
          { label: "品名", value: (row) => row.name },
          { label: "手持ち", align: "right", value: (row) => <Quantity value={row.onHand} unit={row.unit} /> },
          {
            label: "使う予定",
            align: "right",
            value: (row) => <Quantity value={row.allocated.add(row.planned)} unit={row.unit} />,
          },
          { label: "製造中", align: "right", value: (row) => <Quantity value={row.inProduction} unit={row.unit} /> },
          { label: "安全在庫", align: "right", value: (row) => <Quantity value={row.safetyStock} unit={row.unit} /> },
          {
            label: "不足",
            align: "right",
            value: (row) => (
              <Quantity value={row.shortage} unit={row.unit} className="font-bold text-destructive" />
            ),
          },
          { label: "使う日", value: (row) => (row.needDate ? formatDate(row.needDate) : "–") },
          permissions.has("productionPlans.edit") && {
            label: "手配",
            align: "right",
            value: (row) => (
              <Button size="sm" asChild>
                <Link href={`/production-plans/new?item=${row.itemId}`}>
                  <CalendarPlus />
                  計画を作成
                </Link>
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}
