/**
 * 開発用 PostgreSQL の起動・停止スクリプト。
 *
 * npm パッケージ(embedded-postgres)に同梱された PostgreSQL 本体を使うため、
 * OS への PostgreSQL や Docker のインストールは不要。データは .local/postgres に保存する。
 * 本番環境では使用しない。
 *
 *   npm run db:start | db:stop | db:status
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "pg";
import { LOCAL_SERVER } from "./local-server";

const ROOT = path.resolve(import.meta.dirname, "..");
const LOCAL_DIR = path.join(ROOT, ".local");
const DATA_DIR = path.join(LOCAL_DIR, "postgres");
const LOG_FILE = path.join(LOCAL_DIR, "postgres.log");

/** 開発用と、テスト用。発表用の erp_demo は、scripts/demo.ts が作る */
const DATABASES = ["erp_dev", "erp_test", "erp_e2e", "erp_demo_test"];

type Binaries = { pg_ctl: string; initdb: string; postgres: string };

async function loadBinaries(): Promise<Binaries> {
  const platform = os.platform() === "win32" ? "windows" : os.platform();
  const name = `@embedded-postgres/${platform}-${os.arch()}`;
  try {
    return (await import(name)) as Binaries;
  } catch {
    throw new Error(
      `${name} が見つかりません。npm install を実行するか、.env の DATABASE_URL で別の PostgreSQL を指定してください。`,
    );
  }
}

function isRunning(bin: Binaries): boolean {
  if (!existsSync(DATA_DIR)) return false;
  return spawnSync(bin.pg_ctl, ["-D", DATA_DIR, "status"]).status === 0;
}

function initialise(bin: Binaries) {
  if (existsSync(path.join(DATA_DIR, "PG_VERSION"))) return;
  mkdirSync(LOCAL_DIR, { recursive: true });
  const passwordFile = path.join(LOCAL_DIR, ".pgpass-init");
  writeFileSync(passwordFile, LOCAL_SERVER.password, { mode: 0o600 });
  try {
    execFileSync(
      bin.initdb,
      [
        `--pgdata=${DATA_DIR}`,
        `--username=${LOCAL_SERVER.user}`,
        `--pwfile=${passwordFile}`,
        "--auth=scram-sha-256",
        "--encoding=UTF8",
        "--locale=C",
      ],
      { stdio: "pipe" },
    );
  } finally {
    rmSync(passwordFile, { force: true });
  }
  console.log("データベース領域を作成しました: .local/postgres");
}

async function createDatabases() {
  const client = new Client({ ...LOCAL_SERVER, database: "postgres" });
  await client.connect();
  try {
    for (const name of DATABASES) {
      const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
      if (found.rowCount === 0) {
        await client.query(`CREATE DATABASE "${name}"`);
        console.log(`データベースを作成しました: ${name}`);
      }
    }
  } finally {
    await client.end();
  }
}

async function start(bin: Binaries) {
  initialise(bin);
  if (!isRunning(bin)) {
    const options = `-p ${LOCAL_SERVER.port} -c listen_addresses=${LOCAL_SERVER.host} -c unix_socket_directories=''`;
    execFileSync(bin.pg_ctl, ["-D", DATA_DIR, "-l", LOG_FILE, "-w", "-o", options, "start"], {
      // pg_ctl が起動したサーバーが標準出力を握り続けないよう切り離す
      stdio: "ignore",
    });
  }
  await createDatabases();
  console.log(`PostgreSQL は起動中です(${LOCAL_SERVER.host}:${LOCAL_SERVER.port})`);
}

function stop(bin: Binaries) {
  if (!isRunning(bin)) {
    console.log("PostgreSQL は停止しています");
    return;
  }
  execFileSync(bin.pg_ctl, ["-D", DATA_DIR, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  console.log("PostgreSQL を停止しました");
}

async function main() {
  const command = process.argv[2];
  const bin = await loadBinaries();
  switch (command) {
    case "start":
      return start(bin);
    case "stop":
      return stop(bin);
    case "status":
      console.log(isRunning(bin) ? `起動中(${LOCAL_SERVER.host}:${LOCAL_SERVER.port})` : "停止中");
      return;
    default:
      throw new Error("使い方: tsx scripts/local-db.ts start|stop|status");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  console.error(`ログ: ${LOG_FILE}`);
  process.exit(1);
});
