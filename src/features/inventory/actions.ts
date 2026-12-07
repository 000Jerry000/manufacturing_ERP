"use server";

import {
  adjustStockSchema,
  createWarehouseSchema,
  transferStockSchema,
  updateWarehouseSchema,
} from "@/features/inventory/schema";
import {
  adjustStock,
  createWarehouse,
  transferStock,
  updateWarehouse,
  warehouseLifecycle,
} from "@/features/inventory/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedMutation } from "@/server/authorized";

const permission = "inventory.edit";

export const adjustStockAction = authorizedMutation({ permission, schema: adjustStockSchema, handler: adjustStock });

export const transferStockAction = authorizedMutation({
  permission,
  schema: transferStockSchema,
  handler: transferStock,
});

export const createWarehouseAction = authorizedMutation({
  permission,
  schema: createWarehouseSchema,
  handler: createWarehouse,
});

export const updateWarehouseAction = authorizedMutation({
  permission,
  schema: updateWarehouseSchema,
  handler: (context, { id, version, values }) => updateWarehouse(context, id, version, values),
});

export const setWarehouseActiveAction = authorizedMutation({
  permission,
  schema: setActiveInput,
  handler: (context, { id, isActive }) => warehouseLifecycle.setActive(context, id, isActive),
});

export const removeWarehouseAction = authorizedMutation({
  permission,
  schema: idInput,
  handler: (context, { id }) => warehouseLifecycle.remove(context, id),
});
