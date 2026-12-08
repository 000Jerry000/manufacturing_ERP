import { requirementColumns } from "@/features/boms/columns";
import { calculateRequirements } from "@/features/boms/queries";
import { bomCalculationSchema } from "@/features/boms/schema";
import { canViewProductCost } from "@/features/items/access";
import { getProduct } from "@/features/products/queries";
import { searchParamsOf } from "@/lib/list-params";
import { findByRouteId } from "@/lib/route-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("products.view", async (context, request, { id = "" }) => {
  const { item } = await findByRouteId(Promise.resolve({ id }), getProduct);
  const params = bomCalculationSchema.parse(searchParamsOf(request));
  const { totals } = await calculateRequirements(item.id, params);
  return exportTable(context, request, {
    entityType: "product",
    title: `必要数_${item.code}_${params.quantity}${item.unit}`,
    columns: requirementColumns(canViewProductCost(context.actor.permissions)),
    rows: totals,
    rowKey: null,
  });
});
