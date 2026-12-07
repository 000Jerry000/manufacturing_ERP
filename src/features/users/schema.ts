import { z } from "zod";
import type { RoleCode } from "@/generated/prisma/enums";
import { kanaText, optionalEmail, optionalId, requiredText } from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { ROLE_CODES } from "@/lib/permissions";

export const userInputSchema = z.object({
  name: requiredText("氏名", 100),
  nameKana: kanaText("フリガナ"),
  email: optionalEmail.pipe(z.string().min(1, "メールアドレスを入力してください")),
  /** 社員以外のアカウントでは未設定 */
  employeeId: optionalId,
  roleCodes: z
    .array(z.enum(ROLE_CODES as [RoleCode, ...RoleCode[]]))
    .min(1, "ロールを1つ以上選択してください")
    .transform((codes) => [...new Set(codes)]),
});

export type UserFormValues = z.input<typeof userInputSchema>;
export type UserInput = z.output<typeof userInputSchema>;

export const userIdSchema = z.object({ userId: z.uuid() });

export const updateUserSchema = userIdSchema.extend({ values: userInputSchema });

export const setUserActiveSchema = userIdSchema.extend({ isActive: z.boolean() });

export const USER_SORT_KEYS = ["nameKana", "email", "lastLoginAt", "createdAt"] as const;

export const userListSchema = z.object({
  q: listParams.text,
  role: listParams.choice(["ALL", ...ROLE_CODES] as ["ALL", ...RoleCode[]], "ALL"),
  status: listParams.choice(["all", "active", "inactive"], "all"),
  sort: listParams.choice(USER_SORT_KEYS, "nameKana"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type UserListParams = z.output<typeof userListSchema>;
