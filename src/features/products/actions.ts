"use server";

import { revalidatePath } from "next/cache";
import { productLifecycle } from "@/features/items/lifecycle";
import { removeBomVersion, updateBom } from "@/features/products/bom-service";
import { updateRouting } from "@/features/products/routing-service";
import {
  createProductSchema,
  updateBomSchema,
  updateProductSchema,
  updateRoutingSchema,
} from "@/features/products/schema";
import { createProduct, updateProduct } from "@/features/products/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "products.edit";

export const createProductAction = authorizedAction({
  permission,
  schema: createProductSchema,
  handler: async (context, input) => {
    const result = await createProduct(context, input);
    revalidatePath("/products");
    return result;
  },
});

export const updateProductAction = authorizedAction({
  permission,
  schema: updateProductSchema,
  handler: async (context, { id, version, values }) => {
    await updateProduct(context, id, version, values);
    revalidatePath("/products", "layout");
  },
});

export const setProductActiveAction = authorizedAction({
  permission,
  schema: setActiveInput,
  handler: async (context, { id, isActive }) => {
    await productLifecycle.setActive(context, id, isActive);
    revalidatePath("/products", "layout");
  },
});

export const stopProductsAction = authorizedMutation(
  bulk(permission, (context, { id }) => productLifecycle.setActive(context, id, false)),
);

export const resumeProductsAction = authorizedMutation(
  bulk(permission, (context, { id }) => productLifecycle.setActive(context, id, true)),
);

export const removeProductAction = authorizedAction({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    await productLifecycle.remove(context, id);
    revalidatePath("/products");
  },
});

export const updateBomAction = authorizedMutation({
  permission,
  schema: updateBomSchema,
  handler: (context, { id, version, values }) => updateBom(context, id, version, values),
});

export const removeBomVersionAction = authorizedMutation({
  permission,
  schema: idInput,
  handler: removeBomVersion,
});

export const updateRoutingAction = authorizedMutation({
  permission,
  schema: updateRoutingSchema,
  handler: (context, { id, version, values }) => updateRouting(context, id, version, values),
});
