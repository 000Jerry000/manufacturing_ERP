"use server";

import { revalidatePath } from "next/cache";
import { companySettingSchema } from "@/features/settings/schema";
import { updateCompanySetting } from "@/features/settings/service";
import { authorizedAction } from "@/server/authorized";

export const updateCompanySettingAction = authorizedAction({
  permission: "settings.edit",
  schema: companySettingSchema,
  handler: async (context, input) => {
    await updateCompanySetting(context, input);
    revalidatePath("/", "layout");
  },
});
