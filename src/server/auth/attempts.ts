import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

/** パスワードを続けて間違えられる回数と、数え直すまでの時間 */
export const MAX_ATTEMPTS = 10;
export const ATTEMPT_WINDOW_MINUTES = 5;

/** rate_limits の key。ログイン ID ごとに 1 行 */
export const attemptKey = (account: string) => `password:${account.toLowerCase().slice(0, 254)}`;
const keyOf = attemptKey;

/**
 * パスワードを照合する前に、アカウントごとの回数を 1 つ進める。上限を超えたら allowed が false になる。
 *
 * 接続元ごとの回数(Better Auth の rateLimit)は、X-Forwarded-For を書き換えると数え直しになるため、
 * それだけでは総当たりを防げない。登録のないログイン ID も同じに数え、登録の有無を見分けられないようにする。
 * 同時に送られても数え漏れがないよう、1 つの SQL で数える。
 */
export async function countAttempt(account: string): Promise<{ allowed: boolean; isFirstRefusal: boolean }> {
  const now = Date.now();
  const expired = now - ATTEMPT_WINDOW_MINUTES * 60_000;
  // 使い終わった行をためない
  await db.rateLimit.deleteMany({ where: { key: { startsWith: "password:" }, lastRequest: { lt: expired } } });
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits (id, key, count, last_request) VALUES (gen_random_uuid(), ${keyOf(account)}, 1, ${now})
    ON CONFLICT (key) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count`;
  return { allowed: row!.count <= MAX_ATTEMPTS, isFirstRefusal: row!.count === MAX_ATTEMPTS + 1 };
}

/** 正しいパスワードを入力したら、数え直す */
export const clearAttempts = (account: string, client: Prisma.TransactionClient = db) =>
  client.rateLimit.deleteMany({ where: { key: keyOf(account) } });
