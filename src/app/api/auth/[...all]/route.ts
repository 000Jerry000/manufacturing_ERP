import { z } from "zod";
import { writeAudit } from "@/server/audit";
import { clearAttempts, countAttempt } from "@/server/auth/attempts";
import { auth } from "@/server/auth/auth";
import { getRequestOrigin } from "@/server/auth/session";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";

/**
 * Better Auth は多数のエンドポイントを持つが、外部に公開するのはログインだけに限定する。
 * ログアウトやパスワード変更は、監査ログを残すためサーバーアクション側で行う。
 */
const SIGN_IN_PATH = "/api/auth/sign-in/email";

const credentialSchema = z.object({ email: z.email().toLowerCase(), password: z.string() });

async function recordFailure(loginId: string, summary: string) {
  const target = await db.user.findUnique({ where: { email: loginId }, select: { id: true } });
  await writeAudit(
    db,
    { ...SYSTEM_CONTEXT, ...(await getRequestOrigin()) },
    {
      action: "LOGIN_FAILED",
      entityType: "user",
      actorName: "(未ログイン)",
      entityId: target?.id,
      entityLabel: loginId,
      summary: `${summary}(${loginId})`,
    },
  );
}

export async function POST(request: Request) {
  if (new URL(request.url).pathname !== SIGN_IN_PATH) {
    return new Response("Not Found", { status: 404 });
  }

  const credential = credentialSchema.safeParse(await request.json().catch(() => null));
  // パスワードをログイン ID 欄に誤入力した場合に備え、メール形式でない値は記録もしない
  if (!credential.success) return Response.json({ code: "INVALID_INPUT" }, { status: 400 });
  const loginId = credential.data.email;

  const { allowed, isFirstRefusal } = await countAttempt(loginId);
  if (!allowed) {
    if (isFirstRefusal) await recordFailure(loginId, "パスワードの間違いが続いたため、ログインを一時的に止めました");
    return Response.json({ code: "TOO_MANY_ATTEMPTS" }, { status: 429 });
  }

  // 回数を数えたログイン ID と、照合するログイン ID が食い違わないよう、読み取った値で送り直す
  const headers = new Headers(request.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  const response = await auth.handler(
    new Request(request.url, { method: "POST", headers, body: JSON.stringify(credential.data) }),
  );

  if (response.ok) await clearAttempts(loginId);
  if (response.status === 401) await recordFailure(loginId, "ログインに失敗しました");
  if (response.status === 403) await recordFailure(loginId, "利用停止中のアカウントなどのためログインを拒否しました");
  return response;
}
