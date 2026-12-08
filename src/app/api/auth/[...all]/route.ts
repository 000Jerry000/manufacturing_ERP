import { z } from "zod";
import { writeAudit } from "@/server/audit";
import { auth } from "@/server/auth/auth";
import { getRequestOrigin } from "@/server/auth/session";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";

/**
 * Better Auth は多数のエンドポイントを持つが、外部に公開するのはログインだけに限定する。
 * ログアウトやパスワード変更は、監査ログを残すためサーバーアクション側で行う。
 */
const SIGN_IN_PATH = "/api/auth/sign-in/email";

const credentialSchema = z.object({ email: z.email() });

export async function POST(request: Request) {
  if (new URL(request.url).pathname !== SIGN_IN_PATH) {
    return new Response("Not Found", { status: 404 });
  }

  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  const response = await auth.handler(request);

  if (response.status === 401 || response.status === 403) {
    // パスワードをログイン ID 欄に誤入力した場合に備え、メール形式の値だけを記録する
    const credential = credentialSchema.safeParse(body);
    const loginId = credential.success ? credential.data.email.toLowerCase() : "(形式不正)";
    const target = credential.success
      ? await db.user.findUnique({ where: { email: loginId }, select: { id: true } })
      : null;
    await writeAudit(
      db,
      { ...SYSTEM_CONTEXT, ...(await getRequestOrigin()) },
      {
        action: "LOGIN_FAILED",
        entityType: "user",
        actorName: "(未ログイン)",
        entityId: target?.id,
        entityLabel: loginId,
        summary:
          response.status === 403
            ? `利用停止中のアカウントなどのためログインを拒否しました(${loginId})`
            : `ログインに失敗しました(${loginId})`,
      },
    );
  }
  return response;
}
