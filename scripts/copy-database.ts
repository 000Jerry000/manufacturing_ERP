/**
 * データベースの中身を、空のデータベースへコピーする。
 *
 * 初期データの登録は問い合わせが 10 万回を超え、離れた場所のデータベースに直接行うと何時間もかかる。
 * そのため手元で作ったものを、表ごとにまとめて送る。pg_dump のインストールは不要。
 *
 *   TARGET_DATABASE_URL="postgresql://..." npm run db:copy
 *
 * コピー元は DATABASE_URL。コピー先には、接続プールを経由しない接続先を指定する。
 * コピー先にデータがある場合は、何も変更せずに終了する。
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { Client } from "pg";
import { DEMO_DATABASE } from "./local-server";

/** ログイン中の記録など、引き継がないもの */
const SKIPPED = ["_prisma_migrations", "sessions", "verifications", "rate_limits"];
/** マイグレーションが登録する表。コピー先の内容は捨て、コピー元の内容に置き換える */
const PRESET = ["permissions", "product_categories", "material_categories"];
const BATCH_SIZE = 1000;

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

async function assertEmpty(target: Client) {
  for (const table of await tablesInOrder(target)) {
    if (PRESET.includes(table)) continue;
    const { rowCount } = await target.query(`SELECT 1 FROM ${quote(table)} LIMIT 1`);
    if (rowCount) {
      throw new Error(`コピー先に既にデータがあるため、中止しました(${table})。空のデータベースを指定してください。`);
    }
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
    await assertEmpty(target);
    console.log("コピー先にマイグレーションを適用しています。");
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: to, DIRECT_DATABASE_URL: to },
      stdio: ["ignore", "ignore", "inherit"],
    });

    const tables = await tablesInOrder(source);
    // 途中で失敗したときに半端なデータを残さないよう、まとめて確定する
    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await target.query("BEGIN");
    for (const table of PRESET) await target.query(`DELETE FROM ${quote(table)}`);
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
