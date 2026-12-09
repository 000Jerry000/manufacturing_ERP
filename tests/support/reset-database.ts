import { execFileSync } from "node:child_process";
import { Client } from "pg";
import { type TestDatabase, testEnvironment } from "./test-env";

/** スキーマを作り直し、マイグレーションと初期データを適用する。取引の履歴は、必要なときだけ登録する */
export async function resetDatabase(database: TestDatabase, { withHistory = false } = {}) {
  const env = testEnvironment(database);
  const client = new Client({ connectionString: env.DATABASE_URL });
  try {
    await client.connect();
  } catch {
    throw new Error("テスト用データベースに接続できません。npm run db:start を実行してください。");
  }
  await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await client.end();

  const options = { env: { ...process.env, ...env }, stdio: "pipe" } as const;
  execFileSync("npx", ["prisma", "migrate", "deploy"], options);
  execFileSync("npx", ["prisma", "db", "seed", ...(withHistory ? [] : ["--", "--masters-only"])], options);
}
