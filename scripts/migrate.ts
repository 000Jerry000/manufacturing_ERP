/**
 * 未適用のマイグレーションを適用する。本番のデータベースにも、これだけを使う。
 *
 *   npm run db:deploy                                  適用する
 *   npm run db:status                                  適用せずに、状況だけを表示する
 *   npm run db:deploy -- --allow-destructive=<名前>     データを消すマイグレーションを、名前を指定して認める
 *
 * 運用中のデータベース(適用済みのマイグレーションがあるもの)には、データを消すか書き換える SQL
 * (列や表の削除、行の削除、列の型の変更など)を含むマイグレーションを、名前を指定して認めない限り適用しない。
 * 空のデータベースには、すべて適用する(消すデータがないため)。
 *
 * Vercel のビルド(npm run vercel-build)では --vercel を付ける。本番のデプロイだけで適用し、
 * プレビューでは MIGRATE_PREVIEW_DATABASE=true のときだけ適用する。ビルドでは、データを消すものは認めない。
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { describeDatabase, directDatabaseUrl, pinDatabase } from "./database-url";
import { type DestructiveStatement, findDestructiveStatements, planMigrations } from "./migration-safety";

const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");

const args = process.argv.slice(2);
const isCheck = args.includes("--check");
const isVercelBuild = args.includes("--vercel");
const allowed = new Set(
  args.flatMap((arg) => (arg.startsWith("--allow-destructive=") ? arg.slice(20).split(",").filter(Boolean) : [])),
);

class Stop extends Error {}

function localMigrations(): string[] {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(MIGRATIONS, entry.name, "migration.sql")))
    .map((entry) => entry.name)
    .toSorted();
}

async function appliedMigrations(url: string) {
  // Neon などは、使っていないと停止しているため、起動を待つ
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 30_000 });
  await client.connect().catch((error: unknown) => {
    throw new Stop(`データベースに接続できません(${describeDatabase(url)}): ${error instanceof Error ? error.message : error}`);
  });
  try {
    const { rows } = await client.query<{ exists: boolean }>(
      "SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS exists",
    );
    if (!rows[0]?.exists) return [];
    const result = await client.query<{ name: string; finishedAt: Date | null; rolledBackAt: Date | null }>(
      `SELECT migration_name AS name, finished_at AS "finishedAt", rolled_back_at AS "rolledBackAt"
       FROM _prisma_migrations ORDER BY started_at`,
    );
    return result.rows;
  } finally {
    await client.end();
  }
}

/** Vercel のビルドで、このデプロイが適用してよいか */
function shouldMigrateInBuild(): boolean {
  const target = process.env.VERCEL_ENV;
  if (target === "production") return true;
  if (target === "preview" && process.env.MIGRATE_PREVIEW_DATABASE === "true") return true;
  console.log(
    `マイグレーションは適用しません(デプロイの種類: ${target ?? "不明"})。` +
      "プレビュー用に別のデータベースを用意した場合は、Preview の環境変数に MIGRATE_PREVIEW_DATABASE=true を設定してください。",
  );
  return false;
}

function reportDestructive(blocked: [string, DestructiveStatement[]][]) {
  console.error("データを消すか書き換える SQL を含むため、適用しません。");
  for (const [name, statements] of blocked) {
    console.error(`\n  ${name}`);
    for (const { label, statement } of statements) console.error(`    - ${label}: ${statement}`);
  }
  console.error(
    [
      "",
      "内容を確認し、データベースのバックアップ(Neon ではブランチ)を作ってから、手元の PC で名前を指定して適用してください。",
      `  DIRECT_URL="本番の直接の接続先" npm run db:deploy -- --allow-destructive=${blocked.map(([name]) => name).join(",")}`,
      "Vercel のビルドでは、データを消すマイグレーションは適用しません。",
    ].join("\n"),
  );
}

async function main() {
  if (isVercelBuild && !shouldMigrateInBuild()) return;
  if (allowed.size > 0 && (process.env.VERCEL || process.env.CI)) {
    throw new Stop("--allow-destructive は、ビルドや CI では使えません。手元の PC で実行してください。");
  }
  const url = directDatabaseUrl();
  if (!url) throw new Stop("DATABASE_URL(または DIRECT_URL)を設定してください。");
  console.log(`対象のデータベース: ${describeDatabase(url)}`);

  const local = localMigrations();
  const plan = planMigrations(local, await appliedMigrations(url));
  if (plan.kind === "failed") {
    throw new Stop(
      `途中で失敗したマイグレーションがあります: ${plan.names.join(", ")}\n` +
        "原因を取り除いてから、npx prisma migrate resolve --rolled-back <名前>(取り消した場合)か --applied <名前>(手で完了させた場合)を実行してください。",
    );
  }
  if (plan.kind === "unknown") {
    throw new Stop(
      `このコードにないマイグレーションが、データベースに適用されています: ${plan.names.join(", ")}\n` +
        "古いコードをデプロイしていないか確認してください。以前のデプロイに戻すときは、Vercel の Instant Rollback を使います。",
    );
  }
  if (plan.pending.length === 0) {
    console.log(`未適用のマイグレーションはありません(適用済み ${local.length} 件)。`);
    return;
  }
  console.log(`未適用のマイグレーション ${plan.pending.length} 件${plan.fresh ? "(空のデータベース)" : ""}:`);
  for (const name of plan.pending) console.log(`  - ${name}`);

  if (!plan.fresh) {
    const blocked = plan.pending
      .map((name) => [name, findDestructiveStatements(readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8"))] as [string, DestructiveStatement[]])
      .filter(([name, statements]) => statements.length > 0 && !allowed.has(name));
    if (blocked.length > 0) {
      reportDestructive(blocked);
      throw new Stop("");
    }
  }
  if (isCheck) {
    console.log("適用するには npm run db:deploy を実行してください。");
    process.exitCode = 1;
    return;
  }
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, ...pinDatabase(url) },
    stdio: ["ignore", "inherit", "inherit"],
  });
}

main().catch((error: unknown) => {
  if (!(error instanceof Stop)) console.error(error);
  else if (error.message) console.error(error.message);
  process.exit(1);
});
