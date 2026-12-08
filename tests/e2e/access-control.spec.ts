import { expect, test } from "@playwright/test";
import { DEMO_ACCOUNTS } from "../../src/lib/demo-accounts";
import { visibleNavigation } from "../../src/lib/navigation";
import { ALL_PERMISSIONS, ROLE_DEFAULTS, withRequiredViews } from "../../src/lib/permissions";
import { DEMO_PASSWORD } from "../support/test-env";
import { login, submitLogin } from "./helpers";

const SCREENS = [
  { path: "/quotations", title: "見積", permission: "quotations.view" },
  { path: "/quotations/new", title: "見積の作成", permission: "quotations.edit" },
  { path: "/sales-orders", title: "受注", permission: "salesOrders.view" },
  { path: "/sales-orders/new", title: "受注の登録", permission: "salesOrders.edit" },
  { path: "/shipments", title: "出荷", permission: "shipments.view" },
  { path: "/shipments/waiting", title: "出荷", permission: "shipments.view" },
  { path: "/sales", title: "売上", permission: "sales.view" },
  { path: "/sales/acceptance", title: "売上", permission: "sales.view" },
  { path: "/sales/summary", title: "売上", permission: "sales.view" },
  { path: "/invoices", title: "請求", permission: "invoices.view" },
  { path: "/invoices/closing", title: "請求", permission: "invoices.view" },
  { path: "/invoices/individual", title: "請求", permission: "invoices.edit" },
  { path: "/invoices/receivables", title: "請求", permission: "invoices.view" },
  { path: "/payments", title: "入金", permission: "payments.view" },
  { path: "/payments/new", title: "入金の登録", permission: "payments.edit" },
  { path: "/customers", title: "得意先", permission: "customers.view" },
  { path: "/customers/new", title: "得意先の登録", permission: "customers.edit" },
  { path: "/suppliers", title: "仕入先", permission: "suppliers.view" },
  { path: "/suppliers/new", title: "仕入先の登録", permission: "suppliers.edit" },
  { path: "/products", title: "製品", permission: "products.view" },
  { path: "/products/new", title: "製品の登録", permission: "products.edit" },
  { path: "/boms", title: "部品構成", permission: "products.view" },
  { path: "/routings", title: "工程順序", permission: "products.view" },
  { path: "/materials", title: "材料", permission: "materials.view" },
  { path: "/materials/new", title: "材料の登録", permission: "materials.edit" },
  { path: "/process-master", title: "工程マスタ", permission: "processes.view" },
  { path: "/process-master/new", title: "工程の登録", permission: "processes.edit" },
  { path: "/calendar", title: "稼働日カレンダー", permission: "productionPlans.view" },
  { path: "/production-plans", title: "生産計画", permission: "productionPlans.view" },
  { path: "/production-plans/capacity", title: "生産計画", permission: "productionPlans.view" },
  { path: "/production-plans/requirements", title: "生産計画", permission: "productionPlans.view" },
  { path: "/production-plans/new", title: "生産計画の作成", permission: "productionPlans.edit" },
  { path: "/production-orders", title: "製造指示", permission: "productionOrders.view" },
  { path: "/production-progress", title: "生産進捗", permission: "productionOrders.view" },
  { path: "/production-progress/orders", title: "生産進捗", permission: "productionOrders.view" },
  { path: "/production-progress/board", title: "生産進捗", permission: "productionOrders.view" },
  { path: "/production-progress/schedule", title: "生産進捗", permission: "productionOrders.view" },
  { path: "/production-completions", title: "生産の完成", permission: "productionOrders.view" },
  { path: "/processes", title: "工程管理", permission: "processes.view" },
  { path: "/work-logs", title: "作業実績", permission: "workLogs.view" },
  { path: "/work-logs/new", title: "作業実績の入力", permission: "workLogs.edit" },
  { path: "/work-logs/summary", title: "作業時間の集計", permission: "workLogs.view" },
  { path: "/costs", title: "製造原価", permission: "costs.view" },
  { path: "/costs/products", title: "製品ごとの原価", permission: "costs.view" },
  { path: "/costs/history", title: "原価の確定の記録", permission: "costs.view" },
  { path: "/costs/rates", title: "単価と配賦", permission: "costs.view" },
  { path: "/costs/rates/history", title: "単価の履歴", permission: "costs.view" },
  { path: "/inspections", title: "品質検査", permission: "inspections.view" },
  { path: "/inspections/waiting", title: "品質検査", permission: "inspections.view" },
  { path: "/inspections/history", title: "測定の記録", permission: "inspections.view" },
  { path: "/inspection-standards", title: "検査基準", permission: "inspections.view" },
  { path: "/inspection-standards/new", title: "検査基準の登録", permission: "inspections.edit" },
  { path: "/defect-reports", title: "不適合と対策", permission: "inspections.view" },
  { path: "/defect-reports/actions", title: "対策の一覧", permission: "inspections.view" },
  { path: "/defect-reports/new", title: "不適合の報告", permission: "inspections.edit" },
  { path: "/defect-categories", title: "不良の分類", permission: "inspections.view" },
  { path: "/purchase-requests", title: "購買依頼", permission: "purchaseRequests.view" },
  { path: "/purchase-requests/suggestions", title: "手配の提案", permission: "purchaseRequests.view" },
  { path: "/purchase-requests/waiting", title: "発注待ちの購買依頼", permission: "purchaseRequests.view" },
  { path: "/purchase-requests/new", title: "購買依頼の登録", permission: "purchaseRequests.edit" },
  { path: "/purchase-orders", title: "発注", permission: "purchaseOrders.view" },
  { path: "/purchase-orders/new", title: "発注の登録", permission: "purchaseOrders.edit" },
  { path: "/goods-receipts", title: "入荷", permission: "goodsReceipts.view" },
  { path: "/goods-receipts/expected", title: "入荷予定", permission: "goodsReceipts.view" },
  { path: "/goods-receipts/returns", title: "仕入先への返品", permission: "goodsReceipts.view" },
  { path: "/purchase-history", title: "購買履歴", permission: "purchaseOrders.view" },
  { path: "/supplier-performance", title: "仕入先の評価", permission: "purchaseOrders.view" },
  { path: "/stock-overview", title: "在庫の概況", permission: "inventory.view" },
  { path: "/inventory", title: "在庫照会", permission: "inventory.view" },
  { path: "/inventory/materials", title: "材料の在庫", permission: "inventory.view" },
  { path: "/inventory/products", title: "製品の在庫", permission: "inventory.view" },
  { path: "/inventory/movements", title: "入出庫の履歴", permission: "inventory.view" },
  { path: "/inventory/warehouses", title: "倉庫", permission: "inventory.view" },
  { path: "/inventory/warehouses/new", title: "倉庫の登録", permission: "inventory.edit" },
  { path: "/stocktakes", title: "棚卸", permission: "stocktakes.view" },
  { path: "/stocktakes/new", title: "棚卸の開始", permission: "stocktakes.edit" },
  { path: "/attendance", title: "勤怠", permission: "attendance.view" },
  { path: "/attendance/daily", title: "日ごとの勤怠", permission: "attendance.view" },
  { path: "/attendance/corrections", title: "勤怠の修正", permission: "attendance.view" },
  { path: "/leaves", title: "休暇の申請", permission: "attendance.view" },
  { path: "/leaves/balances", title: "有給休暇の残日数", permission: "attendance.view" },
  { path: "/schedules", title: "勤務予定", permission: "attendance.view" },
  { path: "/schedules/patterns", title: "勤務パターン", permission: "attendance.view" },
  { path: "/management", title: "経営ダッシュボード", permission: "reports.view" },
  { path: "/reports", title: "売上の分析", permission: "reports.view" },
  { path: "/reports/orders", title: "受注の分析", permission: "reports.view" },
  { path: "/reports/production", title: "生産の分析", permission: "reports.view" },
  { path: "/reports/purchasing", title: "購買の分析", permission: "reports.view" },
  { path: "/reports/inventory", title: "在庫の分析", permission: "reports.view" },
  { path: "/reports/receivables", title: "売掛金の分析", permission: "reports.view" },
  { path: "/analysis/labor", title: "労務の分析", permission: "costs.view" },
  { path: "/analysis/costs", title: "原価の分析", permission: "costs.view" },
  { path: "/analysis/attendance", title: "勤怠の分析", permission: "attendance.view" },
  { path: "/analysis/quality", title: "品質の分析", permission: "inspections.view" },
  { path: "/employees", title: "社員", permission: "employees.view" },
  { path: "/employees/new", title: "社員の登録", permission: "employees.edit" },
  { path: "/employees/departments", title: "部署の設定", permission: "employees.edit" },
  { path: "/users", title: "利用者", permission: "users.view" },
  { path: "/users/new", title: "利用者の登録", permission: "users.edit" },
  { path: "/roles", title: "ロール・権限", permission: "roles.view" },
  { path: "/settings", title: "自社情報", permission: "settings.view" },
  { path: "/audit-logs", title: "監査ログ", permission: "auditLogs.view" },
] as const;

const EXPORTS = [
  ["quotations", "quotations.view"],
  ["sales-orders", "salesOrders.view"],
  ["shipments", "shipments.view"],
  ["sales", "sales.view"],
  ["invoices", "invoices.view"],
  ["invoices/receivables", "invoices.view"],
  ["payments", "payments.view"],
  ["customers", "customers.view"],
  ["suppliers", "suppliers.view"],
  ["products", "products.view"],
  ["boms", "products.view"],
  ["routings", "products.view"],
  ["materials", "materials.view"],
  ["employees", "employees.view"],
  ["users", "users.view"],
  ["process-master", "processes.view"],
  ["production-plans/capacity", "productionPlans.view"],
  ["production-orders", "productionOrders.view"],
  ["production-progress", "productionOrders.view"],
  ["production-progress/orders", "productionOrders.view"],
  ["production-completions", "productionOrders.view"],
  ["processes", "processes.view"],
  ["work-logs", "workLogs.view"],
  ["work-logs/summary", "workLogs.view"],
  ["costs", "costs.view"],
  ["costs/products", "costs.view"],
  ["costs/history", "costs.view"],
  ["costs/rates", "costs.view"],
  ["costs/rates/history", "costs.view"],
  ["inspections", "inspections.view"],
  ["inspections/history", "inspections.view"],
  ["inspection-standards", "inspections.view"],
  ["defect-reports", "inspections.view"],
  ["defect-reports/actions", "inspections.view"],
  ["defect-categories", "inspections.view"],
  ["purchase-requests", "purchaseRequests.view"],
  ["purchase-requests/suggestions", "purchaseRequests.view"],
  ["purchase-requests/waiting", "purchaseRequests.view"],
  ["purchase-orders", "purchaseOrders.view"],
  ["goods-receipts", "goodsReceipts.view"],
  ["goods-receipts/expected", "goodsReceipts.view"],
  ["goods-receipts/returns", "goodsReceipts.view"],
  ["purchase-history", "purchaseOrders.view"],
  ["supplier-performance", "purchaseOrders.view"],
  ["inventory", "inventory.view"],
  ["inventory/materials", "inventory.view"],
  ["inventory/products", "inventory.view"],
  ["inventory/movements", "inventory.view"],
  ["stocktakes", "stocktakes.view"],
  ["attendance", "attendance.view"],
  ["attendance/daily", "attendance.view"],
  ["attendance/corrections", "attendance.view"],
  ["leaves", "attendance.view"],
  ["leaves/balances", "attendance.view"],
  ["schedules", "attendance.view"],
  ["schedules/patterns", "attendance.view"],
] as const;

for (const account of DEMO_ACCOUNTS) {
  const role = account.roleCodes[0];
  const permissions = new Set(
    role === "ADMIN" ? ALL_PERMISSIONS : withRequiredViews(ROLE_DEFAULTS[role].permissions),
  );

  test(`${ROLE_DEFAULTS[role].name}: 権限のあるメニューと画面だけを利用できる`, async ({ page }) => {
    // すべての画面と出力を開くため、標準の制限時間では足りない
    test.slow();
    await login(page, account.email, DEMO_PASSWORD);

    const menu = page.getByRole("navigation", { name: "メインメニュー" });
    const expected = visibleNavigation(permissions).flatMap((g) => g.items.map((item) => item.label));
    const shown = await menu.getByRole("listitem").allInnerTexts();
    expect(shown.map((text) => text.trim())).toEqual(expected);

    for (const screen of SCREENS) {
      const allowed = permissions.has(screen.permission);
      const response = await page.goto(screen.path);
      expect(response?.status(), screen.path).toBe(allowed ? 200 : 403);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        allowed ? screen.title : "この画面を表示する権限がありません",
      );
    }

    for (const [path, permission] of EXPORTS) {
      const csv = await page.request.get(`/${path}/export`);
      expect(csv.status(), path).toBe(permissions.has(permission) ? 200 : 403);
    }
    // 売上の表は売上の画面からも使うため、どちらかの権限があれば出力できる
    const report = async (table: string) => (await page.request.get(`/reports/export?table=${table}`)).status();
    const canExportSales = permissions.has("reports.view") || permissions.has("sales.view");
    expect(await report("sales-by-month")).toBe(canExportSales ? 200 : 403);
    expect(await report("receivable-aging")).toBe(permissions.has("reports.view") ? 200 : 403);
    expect(await report("management-by-month")).toBe(permissions.has("reports.view") ? 200 : 403);
    // 原価・勤怠・品質の表は、それぞれの業務を見られる人だけが出力できる
    for (const [table, permission] of [
      ["labor-by-employee", "costs.view"],
      ["costs-by-product", "costs.view"],
      ["attendance-by-employee", "attendance.view"],
      ["quality-by-item", "inspections.view"],
    ] as const) {
      expect(await report(table), table).toBe(permissions.has(permission) ? 200 : 403);
    }

    // 自分の勤怠は、どのロールでも使える
    expect((await page.goto("/my-attendance"))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("自分の勤怠");
  });
}

test("未ログインでは画面もデータも取得できない", async ({ page, request }) => {
  await page.goto("/users");
  await expect(page).toHaveURL("/login");
  expect((await request.get("/users/export")).status()).toBe(401);
  expect((await request.get("/customers/export")).status()).toBe(401);
  expect((await request.get("/audit-logs/export")).status()).toBe(401);
});

test("ログイン以外の認証 API は公開しない", async ({ request }) => {
  for (const path of ["sign-up/email", "update-user", "change-password", "request-password-reset"]) {
    const response = await request.post(`/api/auth/${path}`, {
      data: { name: "x", email: "x@arctech.example", password: "Password-12345" },
    });
    expect(response.status(), path).toBe(404);
  }
  expect((await request.get("/api/auth/get-session")).status()).toBe(405);
});

test("誤ったパスワードではログインできず、監査ログに残る", async ({ page }) => {
  await submitLogin(page, "sales@arctech.example", "wrong-password-1");
  await expect(page.getByRole("alert").filter({ hasText: "正しくありません" })).toBeVisible();

  await login(page, "admin@arctech.example", DEMO_PASSWORD);
  await page.goto("/audit-logs?action=LOGIN_FAILED");
  await expect(page.getByRole("cell", { name: "ログインに失敗しました(sales@arctech.example)" })).toBeVisible();
});
