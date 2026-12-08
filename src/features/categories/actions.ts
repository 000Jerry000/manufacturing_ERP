"use server";

import { createCategorySchema, updateCategorySchema } from "@/features/categories/schema";
import { defectCategories, materialCategories, productCategories } from "@/features/categories/service";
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

// 不良の分類は、検査を担当する人が扱う

/** 画面のダイアログからは、変更する項目だけが届く */
const defectFields = updateCategorySchema.shape;

export const createDefectCategoryAction = authorizedMutation({
  permission: "inspections.edit",
  schema: createCategorySchema,
  handler: defectCategories.create,
});

export const updateDefectCategoryAction = authorizedMutation({
  permission: "inspections.edit",
  schema: defectFields.values.extend({ id: defectFields.id, version: defectFields.version }),
  handler: (context, { id, version, ...values }) => defectCategories.update(context, id, version, values),
});

export const setDefectCategoryActiveAction = authorizedMutation({
  permission: "inspections.edit",
  schema: setActiveInput,
  handler: (context, { id, isActive }) => defectCategories.setActive(context, id, isActive),
});

export const removeDefectCategoryAction = authorizedMutation({
  permission: "inspections.edit",
  schema: idInput,
  handler: (context, { id }) => defectCategories.remove(context, id),
});
