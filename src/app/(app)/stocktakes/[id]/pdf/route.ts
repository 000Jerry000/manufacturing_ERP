import { canViewAllStockCost } from "@/features/items/access";
import { getCompanySetting } from "@/features/settings/service";
import { CountSheetPdf, StocktakeReportPdf } from "@/features/stocktakes/pdf";
import { getStocktake } from "@/features/stocktakes/queries";
import { documentPdfRoute } from "@/server/pdf/route";

/** 数えている間は棚卸表、数え終わったあとは棚卸報告書 */
export const GET = documentPdfRoute({
  permission: "stocktakes.view",
  entityType: "stocktake",
  find: getStocktake,
  render: async (stocktake, _request, permissions) => {
    const props = { stocktake, companyName: (await getCompanySetting()).name };
    return stocktake.status === "COUNTING"
      ? { title: "棚卸表", document: CountSheetPdf(props) }
      : {
          title: "棚卸報告書",
          document: StocktakeReportPdf({ ...props, showCost: canViewAllStockCost(permissions) }),
        };
  },
});
