/**
 * 本番のデータベースの初期設定。デモデータは登録しない。
 *
 *   DATABASE_URL="本番の接続先" npm run db:init -- --email admin@example.co.jp --name "山田 太郎" --kana "ヤマダ タロウ" [--company "株式会社〇〇"]
 *
 * 1. ロール(システム管理者、営業など)を登録する
 * 2. 自社情報の行を作る。会社名以外は仮の値のため、ログイン後に「自社情報と設定」で正しい値にする
 * 3. 利用者が 1 人もいなければ、最初のシステム管理者を作り、仮のパスワードを 1 回だけ表示する。
 *    初回のログインで、パスワードの変更を求める
 *
 * 何度実行してもよい。登録済みのロール、自社情報、利用者は変更しない。
 * マイグレーション(npm run db:deploy)を先に済ませておく。
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { describeDatabase } from "./database-url";
import { planMigrations } from "./migration-safety";
import type { UserInput } from "@/features/users/schema";

const { values: options } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    kana: { type: "string" },
    company: { type: "string" },
  },
});

/** 自社情報の仮の値。帳票に出るため、未設定とわかる値にする */
const PLACEHOLDER_COMPANY = {
  postalCode: "000-0000",
  address: "(未設定)「自社情報と設定」で入力してください",
  phone: "000-0000-0000",
  invoiceRegistrationNumber: "T0000000000000",
} as const;

class Stop extends Error {}

/** マイグレーションが済んでいなければ、表がないか、列が足りない */
async function assertMigrated(url: string) {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 30_000 });
  await client.connect();
  try {
    const { rows } = await client.query<{ exists: boolean }>(
      "SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS exists",
    );
    const applied = rows[0]?.exists
      ? (
          await client.query<{ name: string; finishedAt: Date | null; rolledBackAt: Date | null }>(
            `SELECT migration_name AS name, finished_at AS "finishedAt", rolled_back_at AS "rolledBackAt" FROM _prisma_migrations`,
          )
        ).rows
      : [];
    const migrations = path.resolve(import.meta.dirname, "../prisma/migrations");
    const local = readdirSync(migrations, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const plan = planMigrations(local, applied);
    if (plan.kind !== "ready" || plan.pending.length > 0) {
      throw new Stop("マイグレーションが済んでいません。先に npm run db:deploy を実行してください。");
    }
  } finally {
    await client.end();
  }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Stop("DATABASE_URL を設定してください。");
  console.log(`対象のデータベース: ${describeDatabase(process.env.DATABASE_URL)}`);
  await assertMigrated(process.env.DATABASE_URL);

  // 初期設定ではログインの処理を使わない。設定がなくても動くように、仮の値を入れる(どこにも保存しない)
  process.env.BETTER_AUTH_SECRET ||= randomBytes(32).toString("base64");
  process.env.BETTER_AUTH_URL ||= "http://localhost:3000";
  // 環境変数を確定させてから読み込む
  const [{ db }, { SYSTEM_CONTEXT }, { createUser }, { userInputSchema }, { seedRoles }] = await Promise.all([
    import("@/server/db"),
    import("@/server/context"),
    import("@/features/users/service"),
    import("@/features/users/schema"),
    import("../prisma/seed/roles"),
  ]);

  try {
    // 書き込む前に、指定の誤りを確かめる。途中で止めると、会社名などを指定し直せなくなるため
    const users = await db.user.count();
    let admin: UserInput | null = null;
    if (users === 0) {
      const input = userInputSchema.safeParse({
        name: options.name ?? "",
        nameKana: options.kana ?? "",
        email: options.email ?? "",
        employeeId: "",
        roleCodes: ["ADMIN"],
      });
      if (!input.success) {
        const flags: Record<string, string> = { name: "--name", nameKana: "--kana", email: "--email" };
        const details = input.error.issues.map(
          (issue) => `- ${flags[String(issue.path[0])] ?? String(issue.path[0])}: ${issue.message}`,
        );
        throw new Stop(`最初のシステム管理者を作るには、次を指定してください。何も登録していません。\n${details.join("\n")}`);
      }
      admin = input.data;
    }

    const roles = await seedRoles();
    console.log(roles > 0 ? `ロールを ${roles} 件登録しました。` : "ロールは登録済みです。");

    const company = await db.companySetting.findUnique({ where: { id: 1 }, select: { name: true } });
    if (company) {
      console.log(`自社情報は登録済みです(${company.name})。`);
    } else {
      const name = options.company?.trim() || "(未設定)会社名";
      await db.companySetting.create({ data: { id: 1, name, ...PLACEHOLDER_COMPANY } });
      console.log(`自社情報を仮の値で登録しました(${name})。ログイン後に「自社情報と設定」で入力してください。`);
    }

    if (!admin) {
      console.log(`利用者が既に ${users} 人いるため、システム管理者は作りません。`);
      return;
    }
    const { temporaryPassword } = await createUser(SYSTEM_CONTEXT, admin);
    console.log(
      [
        "",
        "最初のシステム管理者を作りました。",
        `  メールアドレス: ${admin.email}`,
        `  仮のパスワード: ${temporaryPassword}`,
        "",
        "仮のパスワードは、ここにだけ表示します。初回のログインで、新しいパスワードへの変更を求めます。",
      ].join("\n"),
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Stop ? error.message : error);
  process.exit(1);
});
