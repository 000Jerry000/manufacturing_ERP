/** データを消すか、書き換える SQL。運用中のデータベースには、確認してから適用する */
const DESTRUCTIVE: { label: string; pattern: RegExp }[] = [
  { label: "データベースの削除", pattern: /\bDROP\s+DATABASE\b/i },
  { label: "スキーマの削除", pattern: /\bDROP\s+SCHEMA\b/i },
  { label: "表の削除", pattern: /\bDROP\s+TABLE\b/i },
  { label: "列の削除", pattern: /\bDROP\s+COLUMN\b/i },
  { label: "型の削除", pattern: /\bDROP\s+TYPE\b/i },
  { label: "全行の削除", pattern: /\bTRUNCATE\b/i },
  { label: "行の削除", pattern: /\bDELETE\s+FROM\b/i },
  { label: "列の型の変更", pattern: /\bALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE\b/i },
];

export type DestructiveStatement = { label: string; statement: string };

/** コメントを除く。Prisma は、削除の警告をコメントに書くため */
const withoutComments = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");

/** マイグレーションの SQL から、データを消すか書き換える文を探す */
export function findDestructiveStatements(sql: string): DestructiveStatement[] {
  const found: DestructiveStatement[] = [];
  for (const raw of withoutComments(sql).split(";")) {
    const statement = raw.replace(/\s+/g, " ").trim();
    for (const { label, pattern } of DESTRUCTIVE) {
      if (pattern.test(statement)) found.push({ label, statement: statement.slice(0, 160) });
    }
  }
  return found;
}

type AppliedMigration = { name: string; finishedAt: Date | null; rolledBackAt: Date | null };

export type MigrationPlan =
  | { kind: "failed"; names: string[] }
  | { kind: "unknown"; names: string[] }
  | { kind: "ready"; fresh: boolean; pending: string[] };

/**
 * 適用済みの記録(_prisma_migrations)と、リポジトリのマイグレーションを比べる。
 *
 * - failed: 途中で失敗したものがある。prisma migrate resolve で対処するまで、何も適用しない
 * - unknown: リポジトリにないものが適用済み。古いコードで、新しいデータベースを変えようとしている
 * - ready: 適用するもの。fresh は、まだ 1 つも適用していない(空の)データベース
 */
export function planMigrations(local: string[], applied: AppliedMigration[]): MigrationPlan {
  const failed = applied.filter((row) => row.finishedAt === null && row.rolledBackAt === null);
  if (failed.length > 0) return { kind: "failed", names: failed.map((row) => row.name) };
  const done = new Set(applied.filter((row) => row.finishedAt !== null && row.rolledBackAt === null).map((row) => row.name));
  const unknown = [...done].filter((name) => !local.includes(name));
  if (unknown.length > 0) return { kind: "unknown", names: unknown.toSorted() };
  return { kind: "ready", fresh: done.size === 0, pending: local.filter((name) => !done.has(name)).toSorted() };
}
