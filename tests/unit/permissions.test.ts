import { describe, expect, it } from "vitest";
import { MODULE_KEYS, ROLE_CODES, ROLE_DEFAULTS, GRANTABLE_PERMISSIONS, withRequiredViews } from "@/lib/permissions";
import { NAV_GROUPS, visibleNavigation } from "@/lib/navigation";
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
    const modules = new Set(items.flatMap((item) => [item.permission].flat().map((permission) => permission.split(".")[0])));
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
      ["在庫管理", ["在庫の概況", "在庫照会"]],
      ["マスタ管理", ["マスタの一覧"]],
      ["経営分析", ["帳票"]],
    ]);
  });
});
