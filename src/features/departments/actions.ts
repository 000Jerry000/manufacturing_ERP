"use server";

import { revalidatePath } from "next/cache";
import { departmentsSchema } from "@/features/departments/schema";
import { saveDepartments } from "@/features/departments/service";
import { authorizedAction } from "@/server/authorized";

export const saveDepartmentsAction = authorizedAction({
  permission: "employees.edit",
  schema: departmentsSchema,
  handler: async (context, input) => {
    await saveDepartments(context, input);
    revalidatePath("/employees", "layout");
  },
});
