import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MODULE_KEYS, ROLE_CODES, ROLE_DEFAULTS, GRANTABLE_PERMISSIONS, withRequiredViews } from "@/lib/permissions";
import { NAV_GROUPS, locateScreen, visibleNavigation } from "@/lib/navigation";
import { resolvePermissions } from "@/lib/permissions";

describe("権限カタログ", () => {
  it("初期ロールの権限は、付与できる権限だけで構成される", () => {
    for (const code of ROLE_CODES) {
      for (const permission of ROLE_DEFAULTS[code].permissions) {
        expect(GRANTABLE_PERMISSIONS, code).toContain(permission);
      }
    }
  });

  it("利用者とロールの編集は、システム管理者以外に付与できない", () => {
    expect(GRANTABLE_PERMISSIONS).not.toContain("users.edit");
    expect(GRANTABLE_PERMISSIONS).not.toContain("roles.edit");
  });

  it("登録や承認の権限には参照権限を補う", () => {
    expect(withRequiredViews(["quotations.approve"])).toEqual(["quotations.view", "quotations.approve"]);
  });

  it("すべてのモジュールにメニューから進め、同じ画面は重複しない", () => {
    const items = NAV_GROUPS.flatMap((group) => group.items);
    const modules = new Set(items.flatMap((item) => [item.permission ?? []].flat().map((permission) => permission.split(".")[0])));
    expect([...modules].toSorted()).toEqual([...MODULE_KEYS].toSorted());
    expect(new Set(items.map((item) => item.href)).size).toBe(items.length);
  });
});

describe("権限の解決", () => {
  it("システム管理者は付与行がなくても全権限を持つ", () => {
    const result = resolvePermissions([{ code: "ADMIN", permissions: [] }]);
    expect(result.isAdmin).toBe(true);
    expect(result.permissions.has("users.edit")).toBe(true);
  });

  it("兼務の場合は各ロールの権限を合算し、廃止済みの権限は無視する", () => {
    const { permissions } = resolvePermissions([
      { code: "SALES", permissions: [{ permission: "quotations.view" }, { permission: "obsolete.view" }] },
      { code: "WAREHOUSE", permissions: [{ permission: "inventory.view" }] },
    ]);
    expect([...permissions]).toEqual(["quotations.view", "inventory.view"]);
  });

  it("権限のないグループはメニューに表示しない", () => {
    const groups = visibleNavigation(new Set(["inventory.view"]));
    expect(groups.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ["ダッシュボード", ["ホーム", "通知"]],
      ["在庫管理", ["在庫の概況", "在庫照会", "倉庫と棚番"]],
      ["勤怠・人事管理", ["自分の勤怠"]],
      ["帳票・分析", ["帳票"]],
      ["システム管理", ["マスタの一覧"]],
    ]);
  });
});

describe("メニュー", () => {
  it("業務の流れの順に、12 のグループに分ける", () => {
    expect(NAV_GROUPS.map((group) => group.label)).toEqual([
      "ダッシュボード",
      "販売管理",
      "生産管理",
      "購買管理",
      "在庫管理",
      "工数・原価管理",
      "品質管理",
      "出荷管理",
      "請求・入金管理",
      "勤怠・人事管理",
      "帳票・分析",
      "システム管理",
    ]);
  });

  it.each([
    ["/", "ダッシュボード", "ホーム"],
    ["/sales-orders/new", "販売管理", "受注"],
    ["/shipments", "出荷管理", "出荷"],
    ["/shipments/waiting", "出荷管理", "出荷予定"],
    ["/invoices/closing", "請求・入金管理", "請求"],
    ["/invoices/receivables", "請求・入金管理", "売掛金"],
    ["/inventory/warehouses/new", "在庫管理", "倉庫と棚番"],
  ])("%s は「%s」の「%s」にあたる", (pathname, group, item) => {
    const found = locateScreen(pathname);
    expect([found?.group.label, found?.item.label]).toEqual([group, item]);
  });

  it("すべての画面が、どれかのグループに属する", () => {
    const pages = readdirSync("src/app/(app)", { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith("page.tsx"))
      .map((file) => `/${file.replace(/\/?page\.tsx$/, "")}`);
    expect(pages.length).toBeGreaterThan(100);
    expect(pages.filter((pathname) => !locateScreen(pathname))).toEqual([]);
  });
});
