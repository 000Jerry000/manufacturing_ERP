"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { changePasswordSchema } from "@/features/account/schema";
import { changeOwnPassword } from "@/features/account/service";
import { writeAudit } from "@/server/audit";
import { auth } from "@/server/auth/auth";
import { getCurrentUser, getRequestOrigin } from "@/server/auth/session";
import { authorizedAction } from "@/server/authorized";
import { db } from "@/server/db";

export const changePasswordAction = authorizedAction({
  permission: null,
  schema: changePasswordSchema,
  allowTemporaryPassword: true,
  handler: async (context, input) => {
    const session = await auth.api.getSession({ headers: await headers() });
    await changeOwnPassword(context, input, session?.session.token ?? null);
  },
});

export async function logoutAction() {
  const user = await getCurrentUser();
  if (user) {
    await writeAudit(
      db,
      { actor: user, ...(await getRequestOrigin()) },
      {
        action: "LOGOUT",
        entityType: "user",
        entityId: user.id,
        entityLabel: user.name,
        summary: "ログアウトしました",
      },
    );
  }
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
