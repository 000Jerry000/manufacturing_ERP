import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { supplierPerformanceColumns } from "@/features/supplier-performance/columns";
import { listSupplierPerformance } from "@/features/supplier-performance/queries";
import { supplierPerformanceListSchema } from "@/features/supplier-performance/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("purchaseOrders.view", async (context, request) => {
  const showPrice = canViewMaterialCost(context.actor.permissions);
  const params = withPriceSort(supplierPerformanceListSchema.parse(searchParamsOf(request)), showPrice, "code");
  return exportTable(context, request, {
    entityType: "supplier",
    title: "仕入先の評価",
    columns: supplierPerformanceColumns(showPrice),
    rows: await listSupplierPerformance(params),
  });
});
