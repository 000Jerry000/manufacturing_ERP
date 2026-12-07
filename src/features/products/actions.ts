"use server";

import { revalidatePath } from "next/cache";
import { productLifecycle } from "@/features/items/lifecycle";
import { createProductSchema, updateBomSchema, updateProductSchema } from "@/features/products/schema";
import { createProduct, updateBom, updateProduct } from "@/features/products/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedAction } from "@/server/authorized";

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

export const removeProductAction = authorizedAction({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    await productLifecycle.remove(context, id);
    revalidatePath("/products");
  },
});

export const updateBomAction = authorizedAction({
  permission,
  schema: updateBomSchema,
  handler: async (context, { id, version, values }) => {
    await updateBom(context, id, version, values);
    revalidatePath("/products", "layout");
  },
});
