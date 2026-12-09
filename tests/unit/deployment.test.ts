import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { directDatabaseUrl, isLocalDatabase } from "../../scripts/database-url";
import { findDestructiveStatements, planMigrations } from "../../scripts/migration-safety";
import { resolveAppUrl } from "@/server/app-url";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../prisma/migrations");
const migrationNames = readdirSync(MIGRATIONS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .toSorted();
const sqlOf = (name: string) => readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");

describe("ログインに使う公開 URL", () => {
  it("BETTER_AUTH_URL があれば、それを使う", () => {
    expect(resolveAppUrl({ BETTER_AUTH_URL: "http://localhost:3000/" })).toEqual({
      baseUrl: "http://localhost:3000",
      trustedOrigins: ["http://localhost:3000"],
    });
  });

  it("Vercel の本番では、本番用のドメインを使い、デプロイごとの URL からのログインも受け付ける", () => {
    const result = resolveAppUrl({
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "erp.vercel.app",
      VERCEL_BRANCH_URL: "erp-git-main-team.vercel.app",
      VERCEL_URL: "erp-abc123-team.vercel.app",
    });
    expect(result.baseUrl).toBe("https://erp.vercel.app");
    expect(result.trustedOrigins).toEqual([
      "https://erp.vercel.app",
      "https://erp-git-main-team.vercel.app",
      "https://erp-abc123-team.vercel.app",
    ]);
  });

  it("プレビューでは、本番用のドメインを使わない", () => {
    const result = resolveAppUrl({
      VERCEL_ENV: "preview",
      VERCEL_PROJECT_PRODUCTION_URL: "erp.vercel.app",
      VERCEL_BRANCH_URL: "erp-git-feature-team.vercel.app",
      VERCEL_URL: "erp-def456-team.vercel.app",
    });
    expect(result.baseUrl).toBe("https://erp-git-feature-team.vercel.app");
    expect(result.trustedOrigins).not.toContain("https://erp.vercel.app");
  });

  it("独自ドメインを設定すれば、それを使い、Vercel の URL も受け付ける", () => {
    const result = resolveAppUrl({
      BETTER_AUTH_URL: "https://erp.example.co.jp",
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "erp.example.co.jp",
      VERCEL_URL: "erp-abc123-team.vercel.app",
    });
    expect(result).toEqual({
      baseUrl: "https://erp.example.co.jp",
      trustedOrigins: ["https://erp.example.co.jp", "https://erp-abc123-team.vercel.app"],
    });
  });

  it("どれもなければ決まらない", () => {
    expect(resolveAppUrl({ BETTER_AUTH_URL: "" }).baseUrl).toBeNull();
  });
});

describe("マイグレーションに使う接続先", () => {
  it("DIRECT_URL、Neon 連携の DATABASE_URL_UNPOOLED、DATABASE_URL の順に使う", () => {
    expect(directDatabaseUrl({ DIRECT_URL: "a", DATABASE_URL_UNPOOLED: "b", DATABASE_URL: "c" })).toBe("a");
    expect(directDatabaseUrl({ DIRECT_URL: "", DATABASE_URL_UNPOOLED: "b", DATABASE_URL: "c" })).toBe("b");
    expect(directDatabaseUrl({ DATABASE_URL: "c" })).toBe("c");
    expect(directDatabaseUrl({})).toBe("");
  });

  it("デモデータを登録できるのは、手元の PC のデータベースだけ", () => {
    expect(isLocalDatabase("postgresql://erp:x@127.0.0.1:5433/erp_dev")).toBe(true);
    expect(isLocalDatabase("postgresql://erp:x@localhost/erp_dev")).toBe(true);
    expect(isLocalDatabase("postgresql://u:x@ep-a-b-123.us-east-1.aws.neon.tech/neondb?sslmode=require")).toBe(false);
    expect(isLocalDatabase("")).toBe(false);
  });
});

describe("データを消すマイグレーションの検出", () => {
  it("列・表・型の削除、行の削除、列の型の変更を見つける", () => {
    const found = findDestructiveStatements(`
      ALTER TABLE "boms" DROP COLUMN "is_current";
      DROP TABLE "old";
      DROP TYPE "RoleCode";
      DELETE FROM "role_permissions" WHERE "permission" = 'x';
      TRUNCATE "logs";
      ALTER TABLE "roles" ALTER COLUMN "code" TYPE VARCHAR(30) USING "code"::text;
      ALTER TABLE "roles" ALTER COLUMN "name" SET DATA TYPE TEXT;
    `);
    expect(found.map(({ label }) => label)).toEqual([
      "列の削除",
      "表の削除",
      "型の削除",
      "行の削除",
      "全行の削除",
      "列の型の変更",
      "列の型の変更",
    ]);
  });

  it("追加や、データを消さない変更は通す。コメントの警告文は見ない", () => {
    expect(
      findDestructiveStatements(`
        /*
          Warnings:
          - You are about to drop the column \`category\` on the table \`products\`.
        */
        -- DropForeignKey は制約の削除で、データは消えない
        ALTER TABLE "a" DROP CONSTRAINT "a_b_fkey";
        DROP INDEX "a_b_idx";
        CREATE TABLE "c" ("id" UUID NOT NULL);
        ALTER TABLE "a" ADD COLUMN "d" TEXT, ALTER COLUMN "e" SET NOT NULL;
        UPDATE "a" SET "d" = 'x';
        INSERT INTO "permissions" ("code") VALUES ('a.view');
      `),
    ).toEqual([]);
  });

  it("これまでのマイグレーションのうち、運用中に確認が必要なものを見つける", () => {
    const flagged = migrationNames.filter((name) => findDestructiveStatements(sqlOf(name)).length > 0);
    expect(flagged).toEqual([
      "20261207201500_use_utc_session_time_zone",
      "20261207230000_add_permissions_and_item_categories",
      "20261207230100_add_bom_and_routing_revisions",
      "20261208010000_extend_production_management",
      "20261208030000_extend_labor_costs_attendance_and_quality",
      "20261208040000_extend_administration",
    ]);
  });
});

describe("マイグレーションの適用計画", () => {
  const applied = (name: string, finished = true) => ({
    name,
    finishedAt: finished ? new Date() : null,
    rolledBackAt: null,
  });

  it("空のデータベースには、すべて適用する", () => {
    expect(planMigrations(["a", "b"], [])).toEqual({ kind: "ready", fresh: true, pending: ["a", "b"] });
  });

  it("適用済みのものは除く", () => {
    expect(planMigrations(["a", "b", "c"], [applied("a"), applied("b")])).toEqual({
      kind: "ready",
      fresh: false,
      pending: ["c"],
    });
  });

  it("途中で失敗したものがあれば、何も適用しない", () => {
    expect(planMigrations(["a", "b"], [applied("a"), applied("b", false)])).toEqual({ kind: "failed", names: ["b"] });
  });

  it("取り消したものは、もう一度適用する", () => {
    const rolledBack = { name: "b", finishedAt: null, rolledBackAt: new Date() };
    expect(planMigrations(["a", "b"], [applied("a"), rolledBack])).toEqual({ kind: "ready", fresh: false, pending: ["b"] });
  });

  it("コードにないものが適用済みなら、古いコードとみなして止める", () => {
    expect(planMigrations(["a"], [applied("a"), applied("z")])).toEqual({ kind: "unknown", names: ["z"] });
  });
});
