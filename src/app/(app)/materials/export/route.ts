import { canViewMaterialCost } from "@/features/items/access";
import { MATERIAL_COLUMNS, MATERIAL_COLUMNS_WITHOUT_COST } from "@/features/materials/columns";
import { listMaterialsForExport } from "@/features/materials/queries";
import { materialListSchema } from "@/features/materials/schema";
import { searchParamsOf } from "@/lib/list-params";
import { authorizedRoute } from "@/server/authorized";
import { exportTable } from "@/server/table-export";

export const GET = authorizedRoute("materials.view", async (context, request) =>
  exportTable(context, request, {
    entityType: "material",
    title: "材料一覧",
    columns: canViewMaterialCost(context.actor.permissions)
      ? MATERIAL_COLUMNS
      : MATERIAL_COLUMNS_WITHOUT_COST,
    rows: await listMaterialsForExport(materialListSchema.parse(searchParamsOf(request))),
  }),
);
