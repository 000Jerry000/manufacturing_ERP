"use server";

import { revalidatePath } from "next/cache";
import { createCustomerSchema, updateCustomerSchema } from "@/features/customers/schema";
import { createCustomer, customerLifecycle, updateCustomer } from "@/features/customers/service";
import { idInput, setActiveInput } from "@/lib/fields";
import { authorizedAction, authorizedMutation } from "@/server/authorized";
import { bulk } from "@/server/bulk";

const permission = "customers.edit";

export const createCustomerAction = authorizedAction({
  permission,
  schema: createCustomerSchema,
  handler: async (context, input) => {
    const result = await createCustomer(context, input);
    revalidatePath("/customers");
    return result;
  },
});

export const updateCustomerAction = authorizedAction({
  permission,
  schema: updateCustomerSchema,
  handler: async (context, { id, version, values }) => {
    await updateCustomer(context, id, version, values);
    revalidatePath("/customers", "layout");
  },
});

export const setCustomerActiveAction = authorizedAction({
  permission,
  schema: setActiveInput,
  handler: async (context, { id, isActive }) => {
    await customerLifecycle.setActive(context, id, isActive);
    revalidatePath("/customers", "layout");
  },
});

export const stopCustomersAction = authorizedMutation(
  bulk(permission, (context, { id }) => customerLifecycle.setActive(context, id, false)),
);

export const resumeCustomersAction = authorizedMutation(
  bulk(permission, (context, { id }) => customerLifecycle.setActive(context, id, true)),
);

export const removeCustomerAction = authorizedAction({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    await customerLifecycle.remove(context, id);
    revalidatePath("/customers");
  },
});
