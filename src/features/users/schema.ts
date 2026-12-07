import { z } from "zod";
import type { RoleCode } from "@/generated/prisma/enums";
import { listParams } from "@/lib/list-params";
import { ROLE_CODES } from "@/lib/permissions";

export const userInputSchema = z.object({
  name: z.string().trim().min(1, "氏名を入力してください").max(100, "100文字以内で入力してください"),
  nameKana: z
    .string()
    .trim()
    .min(1, "フリガナを入力してください")
    .max(100, "100文字以内で入力してください")
    .regex(/^[ァ-ヶー・\s]+$/, "全角カタカナで入力してください"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "254文字以内で入力してください")
    .pipe(z.email("メールアドレスの形式で入力してください")),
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
