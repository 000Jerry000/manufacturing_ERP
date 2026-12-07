"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { updateRolePermissions } from "@/features/roles/service";
import type { RoleCode } from "@/generated/prisma/enums";
import { GRANTABLE_PERMISSIONS, type Permission, ROLE_CODES } from "@/lib/permissions";
import { authorizedAction } from "@/server/authorized";

export const updateRolePermissionsAction = authorizedAction({
  permission: "roles.edit",
  schema: z.object({
    code: z.enum(ROLE_CODES as [RoleCode, ...RoleCode[]]),
    permissions: z.array(z.enum(GRANTABLE_PERMISSIONS as [Permission, ...Permission[]])),
  }),
  handler: async (context, { code, permissions }) => {
    await updateRolePermissions(context, code, permissions);
    revalidatePath("/roles");
  },
});
