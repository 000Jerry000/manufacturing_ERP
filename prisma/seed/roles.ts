import { ROLE_CODES, ROLE_DEFAULTS, withRequiredViews } from "@/lib/permissions";
import { db } from "@/server/db";

/** システムで決めたロール(システム管理者、営業など)を登録する。登録済みのものは変更しない */
export async function seedRoles(): Promise<number> {
  let created = 0;
  for (const [index, code] of ROLE_CODES.entries()) {
    const { name, description, permissions } = ROLE_DEFAULTS[code];
    const existing = await db.role.findUnique({ where: { code } });
    if (existing) continue;
    await db.role.create({
      data: {
        code,
        name,
        description,
        sortOrder: (index + 1) * 10,
        isSystem: true,
        permissions: {
          create: withRequiredViews(permissions).map((permission) => ({ permission })),
        },
      },
    });
    created += 1;
  }
  return created;
}
