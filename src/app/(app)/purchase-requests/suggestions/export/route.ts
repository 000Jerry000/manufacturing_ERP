import { canViewMaterialCost, withPriceSort } from "@/features/items/access";
import { suggestionColumns } from "@/features/replenishment/columns";
import { listSuggestions } from "@/features/replenishment/queries";
import { suggestionListSchema } from "@/features/replenishment/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("purchaseRequests.view", async (context, request) => {
  const showPrice = canViewMaterialCost(context.actor.permissions);
  const params = withPriceSort(suggestionListSchema.parse(searchParamsOf(request)), showPrice, "orderBy");
  return exportTable(context, request, {
    entityType: "purchaseRequest",
    title: "手配の提案",
    columns: suggestionColumns(showPrice),
    rows: await listSuggestions(params),
    rowKey: null,
  });
});
