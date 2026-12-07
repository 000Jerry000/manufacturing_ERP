import { z } from "zod";
import { newPasswordSchema } from "@/lib/password-policy";

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "現在のパスワードを入力してください").max(128),
    newPassword: newPasswordSchema,
    confirmation: z.string().min(1, "確認のため、もう一度入力してください"),
  })
  .refine((value) => value.newPassword === value.confirmation, {
    path: ["confirmation"],
    message: "新しいパスワードと一致しません",
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    path: ["newPassword"],
    message: "現在のパスワードとは異なるものを入力してください",
  });

export type ChangePasswordInput = z.output<typeof changePasswordSchema>;
