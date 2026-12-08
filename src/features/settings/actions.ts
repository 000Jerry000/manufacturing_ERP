"use server";

import { companySettingSchema } from "@/features/settings/schema";
import { updateCompanySetting, updateSystemSetting } from "@/features/settings/service";
import { systemSettingSchema } from "@/features/settings/system-schema";
import { authorizedMutation } from "@/server/authorized";

export const updateCompanySettingAction = authorizedMutation({
  permission: "settings.edit",
  schema: companySettingSchema,
  handler: updateCompanySetting,
});

export const updateSystemSettingAction = authorizedMutation({
  permission: "settings.edit",
  schema: systemSettingSchema,
  handler: updateSystemSetting,
});
