import { z } from "zod";
import { integer, optionalText, requiredText, versionedId } from "@/lib/fields";
import { GRANTABLE_PERMISSIONS, type Permission } from "@/lib/permissions";

/** ロールのコードには使えない文字にして、実在のロールと区別する */
export const NO_COPY = "-";

const roleFields = z.object({
  name: requiredText("ロール名", 50),
  description: optionalText(200),
  sortOrder: integer("表示順", 9999),
});

export const createRoleSchema = roleFields.extend({
  code: z
    .string()
    .transform((value) => value.normalize("NFKC").trim().toUpperCase())
    .pipe(
      z
        .string()
        .min(1, "コードを入力してください")
        .max(30, "30文字以内で入力してください")
        .regex(/^[A-Z][A-Z0-9_]*$/, "英字で始め、英数字と「_」で入力してください")
        // 「ALL」は、一覧の絞り込みで「すべて」を表す
        .refine((code) => code !== "ALL", "「ALL」はコードに使えません"),
    ),
  /** 権限を写すロールのコード。NO_COPY なら、権限のない状態から始める */
  copyFrom: z
    .string()
    .max(30)
    .transform((value) => (value === NO_COPY ? "" : value)),
});

export const updateRoleSchema = roleFields.extend(versionedId.shape);

export const updateRolePermissionsSchema = z.object({
  code: z.string().max(30),
  permissions: z.array(z.enum(GRANTABLE_PERMISSIONS as [Permission, ...Permission[]])),
});

export type CreateRoleInput = z.output<typeof createRoleSchema>;
export type RoleInput = z.output<typeof roleFields>;
