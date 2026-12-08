import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { login, openFromMenu, submitLogin } from "./helpers";

test("利用者の登録から初回ログイン、権限変更、利用停止まで", async ({ page, browser }) => {
  const email = "okubo@arctech.example";
  const newPassword = "Okubo-Password-1";
  await login(page, "admin@arctech.example", DEMO_PASSWORD);

  // 登録: 入力漏れを指摘したうえで、仮パスワードを発行する
  await page.goto("/users/new");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("氏名を入力してください")).toBeVisible();
  await expect(page.getByText("ロールを1つ以上選択してください")).toBeVisible();
  await page.getByLabel("氏名").fill("大久保 翔");
  await page.getByLabel("フリガナ").fill("オオクボ ショウ");
  await page.getByLabel("ログインID(メールアドレス)").fill("Okubo@arctech.example");
  await page.getByRole("checkbox", { name: /^倉庫/ }).click();
  await page.getByRole("button", { name: "登録する" }).click();
  const temporaryPassword = await page.getByTestId("temporary-password").innerText();
  await page.getByRole("button", { name: "控えたので閉じる" }).click();
  await expect(page.getByRole("heading", { name: "大久保 翔" })).toBeVisible();
  const detailUrl = page.url();

  // 初回ログイン: パスワードを変更するまで業務画面に入れない
  const userContext = await browser.newContext();
  const userPage = await userContext.newPage();
  await submitLogin(userPage, email, temporaryPassword);
  await expect(userPage).toHaveURL(/\/password-change$/);
  await userPage.goto("/");
  await expect(userPage).toHaveURL(/\/password-change$/);
  await userPage.getByLabel("現在のパスワード").fill(temporaryPassword);
  await userPage.getByLabel(/^新しいパスワード(?!\()/).fill(newPassword);
  await userPage.getByLabel("新しいパスワード(確認)").fill(newPassword);
  await userPage.getByRole("button", { name: "パスワードを変更する" }).click();
  await expect(userPage.getByRole("heading", { name: "大久保 翔 さん、お疲れさまです" })).toBeVisible();

  // ロール追加: 再ログインなしでメニューと通知に反映される
  await page.getByRole("link", { name: "編集" }).click();
  await page.getByRole("checkbox", { name: /^購買/ }).click();
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page).toHaveURL(detailUrl);
  await userPage.reload();
  await openFromMenu(userPage, "購買管理", "仕入先");
  await expect(userPage.getByRole("heading", { level: 1 })).toHaveText("仕入先");
  await userPage.getByRole("button", { name: "通知(未読 1 件)" }).click();
  await userPage.getByRole("button", { name: /ロールが変更されました/ }).click();
  await expect(userPage.getByRole("button", { name: "通知", exact: true })).toBeAttached();

  // 利用停止: 使用中の端末もログイン画面に戻り、再ログインできない
  await page.getByRole("button", { name: "利用停止" }).click();
  await page.getByRole("button", { name: "利用停止にする" }).click();
  await expect(page.getByRole("button", { name: "利用再開" })).toBeVisible();
  await userPage.reload();
  await expect(userPage).toHaveURL(/\/login$/);
  await submitLogin(userPage, email, newPassword);
  await expect(userPage.getByRole("alert").filter({ hasText: "このアカウントは利用できません" })).toBeVisible();
  await userContext.close();
});

test("権限・自社情報の変更、検索、CSV出力、ログアウト", async ({ page }) => {
  await login(page, "admin@arctech.example", DEMO_PASSWORD);

  // 権限変更: 登録・更新を付けると参照も付く
  await openFromMenu(page, "システム管理", "ロール・権限");
  await page.getByRole("button", { name: /^製造作業者/ }).click();
  // 同じ権限で開く画面が複数あっても、権限の行は 1 つだけ表示する
  await expect(page.getByRole("checkbox", { name: "工程管理の参照" })).toHaveCount(1);
  await expect(page.getByText("工程マスタを含む")).toBeVisible();
  await page.getByRole("checkbox", { name: "在庫の登録・更新" }).click();
  await expect(page.getByRole("checkbox", { name: "在庫の参照" })).toBeChecked();
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("「製造作業者」の権限を変更しました")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^製造作業者/ }).click();
  await expect(page.getByRole("checkbox", { name: "在庫の登録・更新" })).toBeChecked();

  // 自社情報: 形式の誤りを指摘し、保存後も値が残る
  await page.goto("/settings");
  await page.getByLabel("郵便番号").fill("1234567");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("「123-4567」の形式で入力してください")).toBeVisible();
  await page.getByLabel("郵便番号").fill("999-0001");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("自社情報を変更しました")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("郵便番号")).toHaveValue("999-0001");

  // 監査ログで変更前後を確認できる
  await page.goto("/audit-logs?entity=companySetting");
  await page.getByRole("button", { name: "詳細" }).first().click();
  await expect(page.getByRole("dialog").getByRole("cell", { name: "999-0000" })).toBeVisible();
  await page.keyboard.press("Escape");

  // 横断検索から利用者を開く
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("検索する言葉を入力").fill("宮下");
  await page.getByRole("option", { name: "宮下 彩花 sales@arctech.example" }).click();
  await expect(page.getByRole("heading", { name: "宮下 彩花" })).toBeVisible();

  // 一覧の絞り込み結果がそのまま CSV になる
  await page.goto("/users");
  await page.getByLabel("氏名・フリガナ・ログインID").fill("シライシ");
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await expect(page.getByText("全 1 件中 1〜1 件を表示")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "CSV出力" }).click();
  expect((await download).suggestedFilename()).toMatch(/^利用者一覧_\d{4}-\d{2}-\d{2}\.csv$/);

  await page.getByRole("button", { name: /^利用者メニュー/ }).click();
  await page.getByRole("menuitem", { name: "ログアウト" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
