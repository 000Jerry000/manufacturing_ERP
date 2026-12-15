"use server";

import { canViewMaterialCost } from "@/features/items/access";
import { productMaterialCost, productSteps } from "@/features/process-steps/queries";
import { idInput } from "@/lib/fields";
import { authorizedAction } from "@/server/authorized";
import { db } from "@/server/db";

/** 製品を選んだときに、登録してある工程順序と材料費を、見積の計算の初期値にする */
export const loadProductStepsAction = authorizedAction({
  permission: ["quotations.edit", "productionPlans.edit"],
  schema: idInput,
  handler: async ({ actor }, { id }) => ({
    steps: await productSteps(db, id),
    // 材料の単価を見られない人には、材料費を渡さない
    materialUnitCost: canViewMaterialCost(actor.permissions) ? await productMaterialCost(db, id) : null,
  }),
});
