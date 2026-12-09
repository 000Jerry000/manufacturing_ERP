import { canViewProductCost } from "@/features/items/access";
import { getProduct } from "@/features/products/queries";
import { routingCalculationColumns } from "@/features/routings/columns";
import { calculateRouting } from "@/features/routings/queries";
import { routingCalculationSchema } from "@/features/routings/schema";
import { searchParamsOf } from "@/lib/list-params";
import { findByRouteId } from "@/lib/route-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("products.view", async (context, request, { id = "" }) => {
  const { item } = await findByRouteId(Promise.resolve({ id }), getProduct);
  const params = routingCalculationSchema.parse(searchParamsOf(request));
  return exportTable(context, request, {
    entityType: "product",
    title: `工程順序_${item.code}_${params.quantity}${item.unit}`,
    columns: routingCalculationColumns(canViewProductCost(context.actor.permissions)),
    rows: (await calculateRouting(item.id, params)).rows,
  });
});
