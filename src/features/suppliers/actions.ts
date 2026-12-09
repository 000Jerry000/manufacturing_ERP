"use server";

import { revalidatePath } from "next/cache";
import { createSupplierSchema, updateSupplierSchema } from "@/features/suppliers/schema";
import { createSupplier, supplierLifecycle, updateSupplier } from "@/features/suppliers/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "suppliers.edit";

export const createSupplierAction = authorizedAction({
  permission,
  schema: createSupplierSchema,
  handler: async (context, input) => {
    const result = await createSupplier(context, input);
    revalidatePath("/suppliers");
    return result;
  },
});

export const updateSupplierAction = authorizedAction({
  permission,
  schema: updateSupplierSchema,
  handler: async (context, { id, version, values }) => {
    await updateSupplier(context, id, version, values);
    revalidatePath("/suppliers", "layout");
  },
});

export const setSupplierActiveAction = authorizedAction({
  permission,
  schema: setActiveInput,
  handler: async (context, { id, isActive }) => {
    await supplierLifecycle.setActive(context, id, isActive);
    revalidatePath("/suppliers", "layout");
  },
});

export const stopSuppliersAction = authorizedMutation(
  bulk(permission, (context, { id }) => supplierLifecycle.setActive(context, id, false)),
);

export const resumeSuppliersAction = authorizedMutation(
  bulk(permission, (context, { id }) => supplierLifecycle.setActive(context, id, true)),
);

export const removeSupplierAction = authorizedAction({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    await supplierLifecycle.remove(context, id);
    revalidatePath("/suppliers");
  },
});
