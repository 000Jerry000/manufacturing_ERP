"use server";

import { createCategorySchema, updateCategorySchema } from "@/features/categories/schema";
import { materialCategories, productCategories } from "@/features/categories/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

// 区分は、品目のマスタを管理する人が扱う

export const createProductCategoryAction = authorizedMutation({
  permission: "products.edit",
  schema: createCategorySchema,
  handler: productCategories.create,
});

export const updateProductCategoryAction = authorizedMutation({
  permission: "products.edit",
  schema: updateCategorySchema,
  handler: (context, { id, version, values }) => productCategories.update(context, id, version, values),
});

export const setProductCategoryActiveAction = authorizedMutation({
  permission: "products.edit",
  schema: setActiveInput,
  handler: (context, { id, isActive }) => productCategories.setActive(context, id, isActive),
});

export const removeProductCategoryAction = authorizedMutation({
  permission: "products.edit",
  schema: idInput,
  handler: (context, { id }) => productCategories.remove(context, id),
});

export const createMaterialCategoryAction = authorizedMutation({
  permission: "materials.edit",
  schema: createCategorySchema,
  handler: materialCategories.create,
});

export const updateMaterialCategoryAction = authorizedMutation({
  permission: "materials.edit",
  schema: updateCategorySchema,
  handler: (context, { id, version, values }) => materialCategories.update(context, id, version, values),
});

export const setMaterialCategoryActiveAction = authorizedMutation({
  permission: "materials.edit",
  schema: setActiveInput,
  handler: (context, { id, isActive }) => materialCategories.setActive(context, id, isActive),
});

export const removeMaterialCategoryAction = authorizedMutation({
  permission: "materials.edit",
  schema: idInput,
  handler: (context, { id }) => materialCategories.remove(context, id),
});
