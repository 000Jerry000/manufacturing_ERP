"use server";

import { revalidatePath } from "next/cache";
import {
  createEmployeeSchema,
  retireEmployeeSchema,
  updateEmployeeSchema,
} from "@/features/employees/schema";
import {
  createEmployee,
  reinstateEmployee,
  removeEmployee,
  retireEmployee,
  updateEmployee,
} from "@/features/employees/service";
import { idInput } from "@/lib/fields";
import { authorizedAction } from "@/server/authorized";

const permission = "employees.edit";

export const createEmployeeAction = authorizedAction({
  permission,
  schema: createEmployeeSchema,
  handler: async (context, input) => {
    const result = await createEmployee(context, input);
    revalidatePath("/employees");
    return result;
  },
});

export const updateEmployeeAction = authorizedAction({
  permission,
  schema: updateEmployeeSchema,
  handler: async (context, { id, version, values }) => {
    await updateEmployee(context, id, version, values);
    revalidatePath("/employees", "layout");
  },
});

export const retireEmployeeAction = authorizedAction({
  permission,
  schema: retireEmployeeSchema,
  handler: async (context, { id, retirementDate }) => {
    await retireEmployee(context, id, retirementDate);
    revalidatePath("/employees", "layout");
  },
});

export const reinstateEmployeeAction = authorizedAction({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    await reinstateEmployee(context, id);
    revalidatePath("/employees", "layout");
  },
});

export const removeEmployeeAction = authorizedAction({
  permission,
  schema: idInput,
  handler: async (context, { id }) => {
    await removeEmployee(context, id);
    revalidatePath("/employees");
  },
});
