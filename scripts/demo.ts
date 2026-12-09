/**
 * 発表用のデモ環境。開発用のデータベース(erp_dev)とは別の erp_demo を使うため、開発中のデータには影響しない。
 *
 *   npm run demo:reset               最初の状態に戻す
 *   npm run demo:reset -- --rebuild  データを初めから作り直して戻す
 *   npm run demo:start               起動する(別のポートにするには -- --port 3200)
 *
 * 6 か月分の取引の再現には数分かかるため、作ったデータを原本として残し、写して使う。
 * 取引の日付は作った日が基準になるので、日付が変わったときと、プログラムが変わったときは、原本から作り直す。
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client } from "pg";
import { DEMO_PASSWORDS } from "../prisma/seed/demo-credentials";
import { DEMO_ACCOUNTS } from "../src/lib/demo-accounts";
import { businessToday } from "../src/lib/format";
import { ROLE_DEFAULTS } from "../src/lib/permissions";
import { DEMO_DATABASE, LOCAL_SERVER_URL } from "./local-server";

const ROOT = path.resolve(import.meta.dirname, "..");
/** デモ環境に写す原本と、作っている途中の原本 */
const TEMPLATE = `${DEMO_DATABASE}_template`;
const BUILDING = `${DEMO_DATABASE}_building`;
const DEFAULT_PORT = "3000";

const environment = (database: string, port = DEFAULT_PORT) => ({
  ...process.env,
  DATABASE_URL: `${LOCAL_SERVER_URL}/${database}`,
  DIRECT_URL: "",
  DATABASE_URL_UNPOOLED: "",
  BETTER_AUTH_URL: `http://localhost:${port}`,
  // .env がなくても動くように、起動するたびに作る。起動し直すと、ログインもやり直しになる
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || randomBytes(32).toString("base64"),
  SHOW_DEMO_ACCOUNTS: "true",
  // パスワードは利用者ごとに違う(README)。.env の DEMO_USER_PASSWORD ではなく、README の値をログイン画面に入れる
  DEMO_USER_PASSWORD: "",
  // 発表中の画面に、部品の将来の変更についての英語の警告を出さない
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --disable-warning=DeprecationWarning`.trim(),
});

function run(database: string, ...args: string[]) {
  execFileSync("npx", args, { cwd: ROOT, env: environment(database), stdio: ["ignore", "inherit", "inherit"] });
}

/** 画面に出さずに実行し、失敗したときだけ、その出力を見せる */
function runQuietly(database: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync("npx", args, { cwd: ROOT, env: environment(database), encoding: "utf8" });
  if (status !== 0) throw new Error(`${args.join(" ")} に失敗しました。\n${stdout}${stderr}`);
}

const filesIn = (directory: string, pattern: RegExp) =>
  readdirSync(path.join(ROOT, directory), { recursive: true, encoding: "utf8" })
    .map((name) => path.join(directory, name))
    .filter((name) => pattern.test(name))
    .toSorted();

/** 原本の内容を決めるもの。今日の日付と、テーブル、初期データ、業務処理のプログラム */
function currentStamp() {
  const hash = createHash("sha256");
  const sources = [["prisma", /\.(ts|sql)$/], ["src/features", /\.ts$/], ["src/lib", /\.ts$/], ["src/server", /\.ts$/]] as const;
  for (const name of sources.flatMap(([directory, pattern]) => filesIn(directory, pattern))) {
    hash.update(name).update(readFileSync(path.join(ROOT, name)));
  }
  return `${businessToday()} ${hash.digest("hex").slice(0, 16)}`;
}

/** データベースのコメントに残した、作ったときの currentStamp。最後まで作れたものにだけ付いている */
async function stampOf(server: Client, database: string) {
  const { rows } = await server.query<{ stamp: string | null }>(
    "SELECT shobj_description(oid, 'pg_database') AS stamp FROM pg_database WHERE datname = $1",
    [database],
  );
  return rows[0]?.stamp ?? null;
}

const setStamp = (server: Client, database: string, stamp: string) =>
  server.query(`COMMENT ON DATABASE ${database} IS ${server.escapeLiteral(stamp)}`);

const drop = (server: Client, database: string) => server.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);

/** 途中で失敗しても前の原本を使えるように、別の名前で作ってから置き換える */
async function buildTemplate(server: Client, stamp: string) {
  console.log("6 か月分の取引を再現しています。数分かかります。");
  await drop(server, BUILDING);
  await server.query(`CREATE DATABASE ${BUILDING}`);
  runQuietly(BUILDING, "prisma", "generate");
  runQuietly(BUILDING, "prisma", "migrate", "deploy");
  run(BUILDING, "tsx", "--conditions=react-server", "prisma/seed.ts", "--demo");
  await drop(server, TEMPLATE);
  await server.query(`ALTER DATABASE ${BUILDING} RENAME TO ${TEMPLATE}`);
  await setStamp(server, TEMPLATE, stamp);
}

async function restore(server: Client, stamp: string) {
  await drop(server, DEMO_DATABASE);
  await server.query(`CREATE DATABASE ${DEMO_DATABASE} TEMPLATE ${TEMPLATE}`);
  // データベースごとの設定は写されない。ないと、日時が 9 時間ずれる(マイグレーション use_utc_session_time_zone を参照)
  await server.query(`ALTER DATABASE ${DEMO_DATABASE} SET timezone TO 'UTC'`);
  run(DEMO_DATABASE, "tsx", "--conditions=react-server", "prisma/demo-ready.ts");
  await setStamp(server, DEMO_DATABASE, stamp);
}

async function withServer(action: (server: Client) => Promise<void>) {
  execFileSync("npx", ["tsx", "scripts/local-db.ts", "start"], { cwd: ROOT, stdio: "inherit" });
  const server = new Client({ connectionString: `${LOCAL_SERVER_URL}/postgres` });
  await server.connect();
  try {
    await action(server);
  } finally {
    await server.end();
  }
}

async function reset(server: Client, rebuild: boolean) {
  const stamp = currentStamp();
  if (rebuild || (await stampOf(server, TEMPLATE)) !== stamp) await buildTemplate(server, stamp);
  await restore(server, stamp);

  console.log("\nデモアカウント");
  for (const { email, roleCodes } of DEMO_ACCOUNTS) {
    console.log(`  ${email.padEnd(28)}${DEMO_PASSWORDS[email].padEnd(26)}${ROLE_DEFAULTS[roleCodes[0]].name}`);
  }
  console.log(`\nデモ環境を、${businessToday()} の最初の状態に戻しました。`);
}

/** ビルドしたあとに、画面やプログラムが変わったかどうか */
function needsBuild() {
  const built = path.join(ROOT, ".next/BUILD_ID");
  if (!existsSync(built)) return true;
  const builtAt = statSync(built).mtimeMs;
  // src/generated は、データを作り直すたびに書き直される。内容は schema.prisma で決まる
  const written = filesIn("src", /\.\w+$/).filter((name) => !name.startsWith(path.join("src", "generated")));
  const sources = [...written, "prisma/schema.prisma", "next.config.ts", "package-lock.json"];
  return sources.some((name) => statSync(path.join(ROOT, name)).mtimeMs > builtAt);
}

async function start(port: string) {
  await withServer(async (server) => {
    const stamp = await stampOf(server, DEMO_DATABASE);
    if (stamp !== currentStamp()) await reset(server, false);
  });
  if (needsBuild()) run(DEMO_DATABASE, "next", "build");
  console.log(`\nhttp://localhost:${port} を開いてください。終了するには Ctrl + C を押します。`);
  const app = spawn("npx", ["next", "start", "-H", "localhost", "-p", port], {
    cwd: ROOT,
    env: environment(DEMO_DATABASE, port),
    stdio: "inherit",
  });
  app.on("exit", (code) => process.exit(code ?? 0));
}

async function main() {
  config({ path: path.join(ROOT, ".env"), quiet: true });
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { rebuild: { type: "boolean", default: false }, port: { type: "string", short: "p", default: DEFAULT_PORT } },
  });
  switch (positionals[0]) {
    case "reset":
      return withServer((server) => reset(server, values.rebuild));
    case "start":
      return start(values.port);
    default:
      throw new Error("使い方: npm run demo:reset [-- --rebuild] または npm run demo:start [-- --port 3200]");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
