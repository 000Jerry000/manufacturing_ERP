"use server";

import { revalidatePath } from "next/cache";
import { materialLifecycle } from "@/features/items/lifecycle";
import { createMaterialSchema, updateMaterialSchema } from "@/features/materials/schema";
import { createMaterial, updateMaterial } from "@/features/materials/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "materials.edit";

export const createMaterialAction = authorizedAction({
  permission,
  schema: createMaterialSchema,
  handler: async (context, input) => {
    const result = await createMaterial(context, input);
    revalidatePath("/materials");
    return result;
  },
});

export const updateMaterialAction = authorizedAction({
  permission,
  schema: updateMaterialSchema,
  handler: async (context, { id, version, values }) => {
    await updateMaterial(context, id, version, values);
    revalidatePath("/materials", "layout");
  },
});

export const setMaterialActiveAction = authorizedAction({
  permission,
  schema: setActiveInput,
  handler: async (context, { id, isActive }) => {
    await materialLifecycle.setActive(context, id, isActive);
    revalidatePath("/materials", "layout");
  },
});

export const stopMaterialsAction = authorizedMutation(
  bulk(permission, (context, { id }) => materialLifecycle.setActive(context, id, false)),
);

export const resumeMaterialsAction = authorizedMutation(
  bulk(permission, (context, { id }) => materialLifecycle.setActive(context, id, true)),
);

export const removeMaterialAction = authorizedAction({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    await materialLifecycle.remove(context, id);
    revalidatePath("/materials");
  },
});
