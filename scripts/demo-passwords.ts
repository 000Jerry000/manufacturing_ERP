/**
 * デモアカウント(9 人)のパスワードを、README の表の値(prisma/seed/demo-credentials.ts)にそろえる。
 * README のパスワードで公開するデモで、npm run db:copy のあとに実行する。デモアカウント以外の利用者は変更しない。
 *
 *   DATABASE_URL="デモの接続先" npm run db:demo-passwords -- --check   確かめるだけ(何も変更しない)
 *   DATABASE_URL="デモの接続先" npm run db:demo-passwords              README の値にそろえる
 *
 * そろえるときは、パスワードのほか、ログインできない状態(利用停止、初回のパスワード変更、間違いが続いたことによる停止)も
 * 解除し、ログイン中のセッションを終わらせる。変更した利用者は監査ログに残す。
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { DEMO_PASSWORDS } from "../prisma/seed/demo-credentials";
import { describeDatabase } from "./database-url";

const { values: options } = parseArgs({ options: { check: { type: "boolean", default: false } } });

class Stop extends Error {}

async function main() {
  if (!process.env.DATABASE_URL) throw new Stop("DATABASE_URL を設定してください。");
  console.log(`対象のデータベース: ${describeDatabase(process.env.DATABASE_URL)}`);
  // ログインの処理は使わない。設定がなくても動くように、仮の値を入れる(どこにも保存しない)
  process.env.BETTER_AUTH_SECRET ||= randomBytes(32).toString("base64");
  process.env.BETTER_AUTH_URL ||= "http://localhost:3000";
  const [{ db }, { SYSTEM_CONTEXT }, { writeAudit }, attempts, { DEMO_ACCOUNTS }, { ROLE_DEFAULTS }] = await Promise.all([
    import("@/server/db"),
    import("@/server/context"),
    import("@/server/audit"),
    import("@/server/auth/attempts"),
    import("@/lib/demo-accounts"),
    import("@/lib/permissions"),
  ]);

  try {
    const now = Date.now();
    const states = await Promise.all(
      DEMO_ACCOUNTS.map(async (account) => {
        const user = await db.user.findUnique({
          where: { email: account.email },
          select: {
            id: true,
            name: true,
            isActive: true,
            mustChangePassword: true,
            accounts: { where: { providerId: "credential" }, select: { password: true } },
          },
        });
        const hash = user?.accounts[0]?.password;
        const limit = await db.rateLimit.findUnique({ where: { key: attempts.attemptKey(account.email) } });
        const locked =
          limit !== null &&
          limit.count > attempts.MAX_ATTEMPTS &&
          Number(limit.lastRequest) > now - attempts.ATTEMPT_WINDOW_MINUTES * 60_000;
        return {
          account,
          user,
          role: ROLE_DEFAULTS[account.roleCodes[0]].name,
          matches: hash ? await verifyPassword({ hash, password: DEMO_PASSWORDS[account.email] }) : false,
          locked,
        };
      }),
    );

    const found = states.filter((state) => state.user);
    if (found.length === 0) {
      throw new Stop("デモアカウントが 1 人もいません。デモ用のデータベースを指定してください。何も変更していません。");
    }
    const ready = (state: (typeof states)[number]) =>
      state.user !== null && state.matches && state.user.isActive && !state.user.mustChangePassword && !state.locked;

    console.log("");
    for (const state of states) {
      const notes = !state.user
        ? ["登録なし"]
        : [
            state.matches ? "README のパスワード: 一致" : "README のパスワード: 不一致",
            ...(state.user.isActive ? [] : ["利用停止中"]),
            ...(state.user.mustChangePassword ? ["初回のパスワード変更が必要"] : []),
            ...(state.locked ? ["間違いが続いたためログインを停止中"] : []),
          ];
      console.log(`${ready(state) ? "OK " : "NG "} ${state.role.padEnd(8, "　")} ${state.account.email.padEnd(28)} ${notes.join("、")}`);
    }
    console.log("");

    const pending = found.filter((state) => !ready(state));
    if (options.check) {
      console.log(
        pending.length === 0
          ? `${found.length} 人とも、README のパスワードでログインできます。`
          : `${pending.length} 人は、README のパスワードでログインできません。そろえるには --check を付けずに実行します。`,
      );
      if (found.length < DEMO_ACCOUNTS.length) console.log(`${DEMO_ACCOUNTS.length - found.length} 人は登録がありません。`);
      if (pending.length > 0) process.exitCode = 1;
      return;
    }

    for (const state of pending) {
      const user = state.user!;
      const passwordHash = await hashPassword(DEMO_PASSWORDS[state.account.email]);
      await db.$transaction(async (tx) => {
        await tx.account.updateMany({ where: { userId: user.id, providerId: "credential" }, data: { password: passwordHash } });
        await tx.user.update({ where: { id: user.id }, data: { isActive: true, mustChangePassword: false } });
        await tx.session.deleteMany({ where: { userId: user.id } });
        await attempts.clearAttempts(state.account.email, tx);
        await writeAudit(tx, SYSTEM_CONTEXT, {
          action: "PASSWORD_RESET",
          entityType: "user",
          entityId: user.id,
          entityLabel: user.name,
          summary: `デモアカウント「${user.name}」のパスワードを README の値にしました`,
        });
      });
    }
    console.log(
      pending.length === 0
        ? "変更はありません。全員、README のパスワードでログインできます。"
        : `${pending.length} 人のパスワードを README の値にしました。`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
