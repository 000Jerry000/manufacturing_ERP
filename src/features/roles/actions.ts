"use server";

import { createRoleSchema, updateRolePermissionsSchema, updateRoleSchema } from "@/features/roles/schema";
import { createRole, deleteRole, updateRole, updateRolePermissions } from "@/features/roles/service";
import { idInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

export const createRoleAction = authorizedMutation({
  permission: "roles.edit",
  schema: createRoleSchema,
  handler: async (context, input) => {
    const { code } = await createRole(context, input);
    return { href: `/roles?role=${code}` };
  },
});

export const updateRoleAction = authorizedMutation({
  permission: "roles.edit",
  schema: updateRoleSchema,
  handler: (context, { id, version, ...input }) => updateRole(context, id, version, input),
});

export const deleteRoleAction = authorizedMutation({
  permission: "roles.edit",
  schema: idInput,
  handler: (context, { id }) => deleteRole(context, id),
});

export const updateRolePermissionsAction = authorizedMutation({
  permission: "roles.edit",
  schema: updateRolePermissionsSchema,
  handler: (context, { code, permissions }) => updateRolePermissions(context, code, permissions),
});
