import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MASTER_PERMISSIONS } from "@/features/masters/access";
import { MASTER_GROUPS } from "@/features/masters/overview";
import { ANALYSIS_PERMISSIONS, REPORT_PERMISSIONS } from "@/features/reports/access";
import { ANALYSES } from "@/features/reports/definition";
import { REPORTS, type ReportDefinition, allowedReports, canExportTable } from "@/features/reports/reports";
import { REPORT_TABLES, type ReportTableKey } from "@/features/reports/tables";
import { AUDIT_ENTITIES, AUDIT_MODULES } from "@/lib/audit";
import { ALL_PERMISSIONS, type Permission } from "@/lib/permissions";

const sources = (pattern: string) =>
  globSync(pattern)
    .toSorted()
    .map((file) => ({ file, text: readFileSync(file, "utf8") }));

/** メニューに出さないだけでは、URL を直接開けてしまう。画面・出力・操作のすべてに、サーバー側の確認があることを調べる */
describe("サーバー側での権限の確認", () => {
  /** ログインしていれば使える画面。表示する内容は、それぞれの権限で決める */
  const FOR_ALL_USERS = [
    "src/app/(app)/my-attendance/page.tsx",
    "src/app/(app)/notifications/page.tsx",
    "src/app/(app)/notifications/settings/page.tsx",
    "src/app/(app)/page.tsx",
  ];

  it("すべての画面で、権限かログインを確認する", () => {
    const pages = sources("src/app/(app)/**/page.tsx");
    expect(pages.length).toBeGreaterThan(100);
    const unguarded = pages.filter(
      ({ text }) =>
        !/await (requirePermission|loadAnalysisContext)\(/.test(text) &&
        // 複数の権限のどれかで開ける画面は、確認に通らなければ 403 にする
        !(text.includes("await requireUser()") && text.includes("forbidden()")),
    );
    expect(unguarded.map(({ file }) => file)).toEqual(FOR_ALL_USERS);
    for (const { file, text } of unguarded) expect(text, file).toContain("await requireUser()");
  });

  /** ログインせずに使う入り口。稼働の確認は、利用者のデータを返さない */
  const PUBLIC_ROUTES = ["src/app/api/health/route.ts"];

  it("すべての出力と PDF で、権限を確認する", () => {
    const routes = sources("src/app/**/route.ts").filter(
      ({ file }) => !file.startsWith("src/app/api/auth/") && !PUBLIC_ROUTES.includes(file),
    );
    expect(routes.length).toBeGreaterThan(50);
    expect(routes.filter(({ text }) => !/GET = (authorizedRoute|documentPdfRoute)\(/.test(text)).map(({ file }) => file)).toEqual([]);
    // 別の方法で公開する入り口がないこと
    expect(routes.filter(({ text }) => /export (async )?function/.test(text)).map(({ file }) => file)).toEqual([]);
  });

  it("ログインせずに使う入り口は、稼働の確認だけで、データを読むのは会社の設定の有無だけ", () => {
    const routes = sources("src/app/api/**/route.ts").filter(({ file }) => !file.startsWith("src/app/api/auth/"));
    expect(routes.map(({ file }) => file)).toEqual(PUBLIC_ROUTES);
    const [health] = routes;
    expect(health!.text.match(/db\.\w+\.\w+\(/g)).toEqual(["db.companySetting.findUnique("]);
    expect(health!.text).toContain("select: { id: true }");
    expect(health!.text).not.toMatch(/export const (POST|PUT|PATCH|DELETE)/);
  });

  it("すべてのサーバーアクションで、権限かログインを確認する", () => {
    const actions = sources("src/features/**/*.ts").filter(({ text }) => text.startsWith('"use server"'));
    expect(actions.length).toBeGreaterThan(20);
    const unguarded = actions.flatMap(({ text }) =>
      [...text.matchAll(/^export (?:const|async function|function) (\w+)(.*)$/gm)]
        .filter(([, , rest]) => !/^ = authorized(Action|Mutation)\(/.test(rest!))
        .map(([, name]) => name),
    );
    // ログアウトは、だれでも自分のセッションだけを終える
    expect(unguarded).toEqual(["logoutAction"]);
  });
});

describe("まとめの画面を開ける権限", () => {
  const only = (permission: Permission) => new Set<Permission>([permission]);

  it("一覧に挙げた権限は、どれか 1 つだけでも使える帳票・分析・マスタがある", () => {
    for (const permission of REPORT_PERMISSIONS) expect(allowedReports(only(permission)), permission).not.toEqual([]);
    for (const permission of ANALYSIS_PERMISSIONS) {
      expect(Object.values(ANALYSES).filter(({ allowed }) => allowed(only(permission))), permission).not.toEqual([]);
    }
  });

  it("一覧に挙げていない権限だけでは、使える帳票と分析はない", () => {
    const without = (listed: readonly Permission[]) => new Set(ALL_PERMISSIONS.filter((row) => !listed.includes(row)));
    expect(allowedReports(without(REPORT_PERMISSIONS))).toEqual([]);
    expect(Object.values(ANALYSES).filter(({ allowed }) => allowed(without(ANALYSIS_PERMISSIONS)))).toEqual([]);
  });

  it("マスタの一覧を開ける権限は、載せているマスタの参照権限と一致する", () => {
    const views = new Set(MASTER_GROUPS.flatMap(({ masters }) => masters.map(({ view }) => view)));
    expect([...MASTER_PERMISSIONS].toSorted()).toEqual([...views].toSorted());
  });

  it("権限が 1 つもなければ、どの表も出力できない", () => {
    const keys = Object.keys(REPORT_TABLES) as ReportTableKey[];
    expect(keys.filter((key) => canExportTable(key, new Set()))).toEqual([]);
    // 全権限なら、すべての表を出力できる
    expect(keys.filter((key) => !canExportTable(key, new Set(ALL_PERMISSIONS)))).toEqual([]);
  });

  it("帳票は 20 種類あり、名前は重複しない", () => {
    const reports: ReportDefinition[] = Object.values(REPORTS);
    expect(reports).toHaveLength(20);
    expect(new Set(reports.map(({ title }) => title)).size).toBe(reports.length);
    for (const { title, tables } of reports) expect(tables.length, title).toBeGreaterThan(0);
  });
});

it("監査ログの対象は、どれか 1 つの業務に入る", () => {
  const listed = Object.values(AUDIT_MODULES).flatMap(({ entities }) => [...entities] as string[]);
  expect(listed.toSorted()).toEqual(Object.keys(AUDIT_ENTITIES).toSorted());
});
