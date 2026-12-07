"use server";

import { revalidatePath } from "next/cache";
import {
  setUserActiveSchema,
  updateUserSchema,
  userIdSchema,
  userInputSchema,
} from "@/features/users/schema";
import { createUser, resetPassword, setUserActive, updateUser } from "@/features/users/service";
import { authorizedAction } from "@/server/authorized";

export const createUserAction = authorizedAction({
  permission: "users.edit",
  schema: userInputSchema,
  handler: async (context, input) => {
    const result = await createUser(context, input);
    revalidatePath("/users");
    return result;
  },
});

export const updateUserAction = authorizedAction({
  permission: "users.edit",
  schema: updateUserSchema,
  handler: async (context, { userId, values }) => {
    await updateUser(context, userId, values);
    // 自分の氏名・ロールを変えた場合にメニューも更新する
    revalidatePath("/", "layout");
  },
});

export const setUserActiveAction = authorizedAction({
  permission: "users.edit",
  schema: setUserActiveSchema,
  handler: async (context, { userId, isActive }) => {
    await setUserActive(context, userId, isActive);
    revalidatePath("/users", "layout");
  },
});

export const resetPasswordAction = authorizedAction({
  permission: "users.edit",
  schema: userIdSchema,
  handler: async (context, { userId }) => {
    const result = await resetPassword(context, userId);
    revalidatePath("/users", "layout");
    return result;
  },
});
