import { resolvePermissions } from "@/lib/permissions";
import { type Actor, SYSTEM_CONTEXT, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";

type ActingContext = ServiceContext & { actor: Actor };

/** デモ用の利用者として業務処理を呼び出すための文脈。デモの履歴とテストで使う */
export async function contextFor(account: string): Promise<ActingContext> {
  const user = await db.user.findUniqueOrThrow({
    where: { email: `${account}@arctech.example` },
    include: { roles: { include: { role: { include: { permissions: true } } } } },
  });
  return {
    ...SYSTEM_CONTEXT,
    actor: {
      id: user.id,
      name: user.name,
      ...resolvePermissions(user.roles.map(({ role }) => role)),
    },
  };
}
