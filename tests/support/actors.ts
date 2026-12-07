import { ROLE_DEFAULTS, ALL_PERMISSIONS, withRequiredViews } from "@/lib/permissions";
import { type Actor, SYSTEM_CONTEXT, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";

type ActingContext = ServiceContext & { actor: Actor };

/** デモ用の利用者として業務処理を呼び出すための文脈 */
export async function contextFor(account: string): Promise<ActingContext> {
  const user = await db.user.findUniqueOrThrow({
    where: { email: `${account}@arctech.example` },
    include: { roles: { include: { role: true } } },
  });
  const codes = user.roles.map(({ role }) => role.code);
  const isAdmin = codes.includes("ADMIN");
  return {
    ...SYSTEM_CONTEXT,
    actor: {
      id: user.id,
      name: user.name,
      isAdmin,
      permissions: new Set(
        isAdmin
          ? ALL_PERMISSIONS
          : codes.flatMap((code) => withRequiredViews(ROLE_DEFAULTS[code].permissions)),
      ),
    },
  };
}

export const customerByCode = (code: string) => db.customer.findUniqueOrThrow({ where: { code } });
export const itemByCode = (code: string) => db.item.findUniqueOrThrow({ where: { code } });
