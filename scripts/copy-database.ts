/**
 * データベースの中身を、空のデータベースへコピーする。
 *
 * 初期データの登録は問い合わせが 10 万回を超え、離れた場所のデータベースに直接行うと何時間もかかる。
 * そのため手元で作ったものを、表ごとにまとめて送る。pg_dump のインストールは不要。
 *
 *   TARGET_DATABASE_URL="postgresql://..." npm run db:copy
 *
 * コピー元は DATABASE_URL。コピー先には、接続プールを経由しない接続先を指定する。
 * コピー先にデータがある場合は、何も変更せずに終了する。マイグレーションだけを適用したデータベースは、空とみなす。
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { describeDatabase, pinDatabase } from "./database-url";
import { DEMO_DATABASE } from "./local-server";

/** ログイン中の記録など、引き継がないもの */
const SKIPPED = ["_prisma_migrations", "sessions", "verifications", "rate_limits"];
const BATCH_SIZE = 1000;
const MIGRATIONS = path.resolve(import.meta.dirname, "../prisma/migrations");

/**
 * マイグレーションが行を登録する表(権限の一覧、品目の分類、通知の基準など)。
 * コピー先の内容は捨て、コピー元の内容に置き換える。それ以外の表に行があれば、コピー先は空ではない。
 */
function presetTables(): Set<string> {
  const tables = new Set<string>();
  for (const folder of readdirSync(MIGRATIONS, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const sql = readFileSync(path.join(MIGRATIONS, folder.name, "migration.sql"), "utf8");
    for (const [, table] of sql.matchAll(/INSERT INTO "?(\w+)"?/g)) tables.add(table!);
  }
  return tables;
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** 外部キーの参照先が先になるように並べた、表の名前 */
async function tablesInOrder(client: Client): Promise<string[]> {
  const tables = await client.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
  );
  const references = await client.query<{ name: string; target: string }>(
    `SELECT source.relname AS name, target.relname AS target
     FROM pg_constraint c
     JOIN pg_class source ON source.oid = c.conrelid
     JOIN pg_class target ON target.oid = c.confrelid
     WHERE c.contype = 'f' AND c.conrelid <> c.confrelid AND c.connamespace = 'public'::regnamespace`,
  );
  const remaining = new Set(tables.rows.map((row) => row.name));
  const ordered: string[] = [];
  while (remaining.size > 0) {
    const ready = [...remaining].filter(
      (name) => !references.rows.some((row) => row.name === name && remaining.has(row.target)),
    );
    if (ready.length === 0) throw new Error(`外部キーが循環しています: ${[...remaining].join(", ")}`);
    for (const name of ready) remaining.delete(name);
    ordered.push(...ready);
  }
  return ordered.filter((name) => !SKIPPED.includes(name));
}

async function assertEmpty(target: Client, preset: Set<string>) {
  for (const table of await tablesInOrder(target)) {
    if (preset.has(table)) continue;
    const { rowCount } = await target.query(`SELECT 1 FROM ${quote(table)} LIMIT 1`);
    if (rowCount) {
      throw new Error(`コピー先に既にデータがあるため、中止しました(${table})。空のデータベースを指定してください。`);
    }
  }
}

/** 表の形が違うと、列の値が欠けたままコピーされるため、両方のマイグレーションをそろえる */
async function assertSameMigrations(source: Client, target: Client) {
  const applied = "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1";
  const [a, b] = [await source.query(applied), await target.query(applied)];
  if (JSON.stringify(a.rows) !== JSON.stringify(b.rows)) {
    throw new Error("コピー元のマイグレーションが最新ではありません。コピー元で npm run db:deploy を実行してから、やり直してください。");
  }
}

async function copyTable(source: Client, target: Client, table: string): Promise<number> {
  const { rows: keys } = await source.query<{ name: string }>(
    `SELECT a.attname AS name FROM pg_index i
     JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
     WHERE i.indrelid = $1::regclass AND i.indisprimary`,
    [quote(table)],
  );
  const order = keys.map((key) => quote(key.name)).join(", ");
  let copied = 0;
  for (;;) {
    // 数値や日時を JavaScript の値に変えると精度が落ちるため、JSON の文字列のまま受け渡す
    const { rows } = await source.query<{ count: number; data: string | null }>(
      `SELECT COUNT(*)::int AS count, json_agg(page)::text AS data
       FROM (SELECT * FROM ${quote(table)} ORDER BY ${order} LIMIT ${BATCH_SIZE} OFFSET ${copied}) page`,
    );
    const { count, data } = rows[0]!;
    if (count === 0) return copied;
    await target.query(
      `INSERT INTO ${quote(table)} SELECT * FROM json_populate_recordset(NULL::${quote(table)}, $1::json)`,
      [data],
    );
    copied += count;
  }
}

async function main() {
  const { DATABASE_URL: from, TARGET_DATABASE_URL: to } = process.env;
  if (!from || !to) throw new Error("DATABASE_URL(コピー元)と TARGET_DATABASE_URL(コピー先)を設定してください。");
  const [source, target] = [new Client({ connectionString: from }), new Client({ connectionString: to })];
  await source.connect();
  await target.connect();
  try {
    const identity =
      "SELECT current_database() AS name, inet_server_port() AS port, pg_postmaster_start_time()::text AS started";
    const [a, b] = [await source.query(identity), await target.query(identity)];
    if (JSON.stringify(a.rows[0]) === JSON.stringify(b.rows[0])) {
      throw new Error("コピー元とコピー先が同じデータベースです。");
    }
    if (a.rows[0].name.startsWith(DEMO_DATABASE)) {
      throw new Error("発表用のデモ環境は、パスワードを README に載せているため、ほかへコピーできません。");
    }
    const preset = presetTables();
    await assertEmpty(target, preset);
    console.log(`コピー先(${describeDatabase(to)})にマイグレーションを適用しています。`);
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
      env: { ...process.env, ...pinDatabase(to) },
      stdio: ["ignore", "ignore", "inherit"],
    });
    await assertSameMigrations(source, target);

    const tables = await tablesInOrder(source);
    // 途中で失敗したときに半端なデータを残さないよう、まとめて確定する
    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await target.query("BEGIN");
    // 参照する側の表から消す
    for (const table of (await tablesInOrder(target)).toReversed()) {
      if (preset.has(table)) await target.query(`DELETE FROM ${quote(table)}`);
    }
    let total = 0;
    for (const table of tables) total += await copyTable(source, target, table);
    await target.query("COMMIT");
    console.log(`コピーしました(${tables.length} 表、${total} 行)`);
  } finally {
    await source.end();
    await target.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
