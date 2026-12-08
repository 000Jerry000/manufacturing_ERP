import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, loginAs } from "./helpers";

test("ロール: 権限を写して登録し、権限を変え、変更の前後を監査ログで確かめて削除する", async ({ page }) => {
  await loginAs(page, "admin", DEMO_PASSWORD);
  await page.goto("/roles");
  await page.getByRole("button", { name: "ロールを登録" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("コード").fill("品質");
  await dialog.getByLabel("ロール名").fill("品質保証");
  await choose(page, "権限の元にするロール", "製造作業者");
  await dialog.getByRole("button", { name: "登録する" }).click();
  await expect(dialog.getByText("英字で始め、英数字と「_」で入力してください")).toBeVisible();
  await dialog.getByLabel("コード").fill("quality");
  await dialog.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("ロールを登録しました")).toBeVisible();

  await page.getByRole("button", { name: /^品質保証/ }).click();
  await expect(page.getByRole("heading", { name: /^品質保証/ })).toContainText("QUALITY");
  // 写した権限と、承認を選ぶと補われる参照の権限
  await expect(page.getByRole("checkbox", { name: "作業実績の参照" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "発注の参照" })).not.toBeChecked();
  await page.getByRole("checkbox", { name: "発注の承認" }).click();
  await expect(page.getByRole("checkbox", { name: "発注の参照" })).toBeChecked();
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("未保存の変更")).toHaveCount(0);

  // 利用者の登録で選べる
  await page.goto("/users/new");
  await expect(page.getByRole("checkbox", { name: /^品質保証/ })).toBeVisible();

  await page.goto("/roles?role=QUALITY");
  await page.getByRole("button", { name: "削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page.getByText("ロールを削除しました")).toBeVisible();
  await expect(page.getByRole("button", { name: /^品質保証/ })).toHaveCount(0);

  // 業務と操作で絞り込み、削除する前の内容を確かめる
  await page.goto("/audit-logs");
  await choose(page, "業務", "システム管理");
  await choose(page, "操作", "削除");
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await expect(page).toHaveURL(/module=system/);
  const row = page.getByRole("row").filter({ hasText: "ロール「品質保証」を削除しました" });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "詳細" }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("row", { name: /^ロール名/ })).toContainText("品質保証");
  await expect(detail.getByRole("row", { name: /^発注\(承認\)/ })).toContainText("あり");

  const csv = await (await page.request.get("/audit-logs/export?module=system&action=DELETE")).text();
  expect(csv).toContain("ロール「品質保証」を削除しました");
});

test("通知: 自分で止められる種類を会社が必須にすると、変えられなくなる", async ({ page }) => {
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.getByRole("button", { name: /^通知/ }).click();
  await page.getByRole("link", { name: "すべての通知を見る" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("通知");
  await page.getByRole("link", { name: "通知の設定" }).click();
  const quality = page.getByRole("checkbox", { name: /^品質/ });
  await quality.click();
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("通知の設定を変更しました")).toBeVisible();
  await page.reload();
  await expect(quality).not.toBeChecked();

  await loginAs(page, "admin", DEMO_PASSWORD);
  await page.goto("/settings/notifications");
  await choose(page, "品質の通知", "通知する(必須)");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("会社全体の通知の設定を変更しました")).toBeVisible();

  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/notifications/settings");
  await expect(quality).toBeChecked();
  await expect(quality).toBeDisabled();

  // ほかのテストのために戻す
  await loginAs(page, "admin", DEMO_PASSWORD);
  await page.goto("/settings/notifications");
  await choose(page, "品質の通知", "通知する(利用者が止められる)");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("会社全体の通知の設定を変更しました")).toBeVisible();
});

test("業務の基準: 見積の有効日数を変えると、新しい見積の期限に使う", async ({ page }) => {
  const validUntil = async () => {
    await page.goto("/quotations/new");
    const [issued, until] = await Promise.all(
      ["見積日", "有効期限"].map((label) => page.getByLabel(label).inputValue()),
    );
    return (Date.parse(until!) - Date.parse(issued!)) / 86_400_000;
  };
  const save = async (days: string) => {
    await page.goto("/settings/system");
    await page.getByLabel("見積の有効日数(日)").fill(days);
    await page.getByRole("button", { name: "変更を保存" }).click();
  };
  await loginAs(page, "admin", DEMO_PASSWORD);
  const before = await validUntil();
  await save("0");
  await expect(page.getByText("1以上で入力してください")).toBeVisible();
  await save("45");
  await expect(page.getByText("業務の基準を変更しました")).toBeVisible();
  expect(await validUntil()).toBe(45);
  await save(String(before));
  await expect(page.getByText("業務の基準を変更しました")).toBeVisible();
});

test("品目の区分: マスタの一覧から開き、登録、変更、停止、削除をする", async ({ page }) => {
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto("/masters");
  await page.getByRole("link", { name: "製品の区分" }).last().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("製品の区分");
  await page.getByRole("button", { name: "区分を登録" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("コード").fill("proto");
  await dialog.getByLabel("名前").fill("試作品");
  await dialog.getByLabel("表示順").fill("50");
  await dialog.getByRole("button", { name: "登録する" }).click();
  const row = page.getByRole("row").filter({ hasText: "PROTO" });
  await expect(row).toContainText("試作品");

  await row.getByRole("button", { name: "変更" }).click();
  await dialog.getByLabel("名前").fill("試作・開発品");
  await dialog.getByRole("button", { name: "変更を保存" }).click();
  await expect(row).toContainText("試作・開発品");
  await page.goto("/products/new");
  await choose(page, "区分", "試作・開発品");

  await page.goto("/product-categories");
  await row.getByRole("button", { name: "停止" }).click();
  await expect(row).toContainText("使用停止");
  await row.getByRole("button", { name: "削除" }).click();
  await dialog.getByRole("button", { name: "削除する" }).click();
  await expect(row).toHaveCount(0);
});
