import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { listActiveWarehouses } from "@/features/inventory/queries";
import { getSale, saleStatusOf } from "@/features/sales/queries";
import { ReturnForm } from "@/features/sales/return-form";
import { SCRAP } from "@/features/sales/schema";
import { returnableOf, stockedLineIds } from "@/features/sales/service";
import { businessToday } from "@/lib/format";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";
import { defaultWarehouse } from "@/server/stock";

export const metadata: Metadata = { title: "返品の登録" };

export default async function SalesReturnPage({ params }: PageProps<"/sales/[id]/return">) {
  await requirePermission("sales.edit");
  const sale = await findByRouteId(params, getSale);
  const lines = sale.lines
    .map((line) => ({ ...line, returnable: returnableOf(sale, line).quantity }))
    .filter((line) => line.returnable.gt(0));
  if (sale.type !== "SALE" || saleStatusOf(sale) === "REVERSED" || lines.length === 0) redirect(`/sales/${sale.id}`);
  // 在庫から出していない売上では、戻ってきた製品も在庫に入れない
  const isStocked = (await stockedLineIds(db, sale)).size > 0;
  const [warehouses, warehouse] = await Promise.all([listActiveWarehouses(), defaultWarehouse(db, "PRODUCT")]);

  return (
    <>
      <PageHeader
        title="返品の登録"
        description={`${sale.number} ${sale.customer.name}`}
        trail={[
          { label: "売上", href: "/sales" },
          { label: sale.number, href: `/sales/${sale.id}` },
        ]}
      />
      <ReturnForm
        lines={lines.map((line) => ({
          id: line.id,
          name: line.name,
          specification: line.specification,
          unit: line.unit,
          unitPrice: line.unitPrice.toString(),
          discountRate: line.discountRate.toString(),
          sold: line.quantity.toString(),
          returnable: line.returnable.toString(),
        }))}
        warehouses={(isStocked ? warehouses : []).map((row) => ({ value: row.id, label: row.name }))}
        defaultValues={{
          originalId: sale.id,
          salesDate: businessToday(),
          warehouseId: isStocked ? warehouse.id : SCRAP,
          reship: "NO",
          reason: "",
          lines: lines.map((line) => ({ saleLineId: line.id, quantity: "" })),
        }}
      />
    </>
  );
}
