import { CalendarPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { Button } from "@/components/ui/button";
import { getPositions } from "@/features/inventory/positions";
import { canViewMaterialCost } from "@/features/items/access";
import { PlanNav } from "@/features/production/plan-nav";
import { getSuggestions } from "@/features/replenishment/queries";
import { SuggestionForm } from "@/features/replenishment/suggestion-form";
import { toSuggestionRow } from "@/features/replenishment/suggestion-rows";
import { businessToday, formatDate } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "材料と半製品の所要" };

export default async function RequirementsPage() {
  const { permissions } = await requirePermission("productionPlans.view");
  const showPrice = canViewMaterialCost(permissions);
  const products = (await getPositions(db, { type: "PRODUCT" })).filter((row) => row.shortage.gt(0));
  // 発注点を下回っただけのものは、購買の「手配の提案」で扱う
  const materials = (await getSuggestions(db, { today: businessToday() })).filter((row) => row.position.shortage.gt(0));

  return (
    <>
      <PageHeader
        title="材料と半製品の所要"
        description="生産計画と製造指示に必要な材料と半製品のうち、在庫と入荷の予定では足りないものです。"
      trail={[{ label: "生産計画", href: "/production-plans" }]}
        />
      <PlanNav current="/production-plans/requirements" />
      <SuggestionForm
        title="不足する材料"
        rows={materials.map((row) => toSuggestionRow(row, showPrice))}
        empty="不足する材料はありません。"
        canRequest={permissions.has("purchaseRequests.edit")}
        canOrder={permissions.has("purchaseOrders.edit")}
      />
      <TableCard
        className="mt-4"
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
