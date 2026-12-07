import { getCompanySetting } from "@/features/settings/service";
import { StocktakePdf } from "@/features/stocktakes/pdf";
import { getStocktake } from "@/features/stocktakes/queries";
import { documentPdfRoute } from "@/server/pdf/route";

export const GET = documentPdfRoute({
  permission: "stocktakes.view",
  entityType: "stocktake",
  find: getStocktake,
  render: async (stocktake) => ({
    title: "棚卸表",
    document: StocktakePdf({ stocktake, companyName: (await getCompanySetting()).name }),
  }),
});
