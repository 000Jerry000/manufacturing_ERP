import { type Page, expect } from "@playwright/test";

export async function submitLogin(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("ログインID(メールアドレス)").fill(email);
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
}

export async function login(page: Page, email: string, password: string) {
  await submitLogin(page, email, password);
  await expect(page.getByRole("heading", { name: /お疲れさまです/ })).toBeVisible();
}

/** 検索して選ぶ入力欄から 1 件を選ぶ */
export async function pick(page: Page, label: string, query: string, option: RegExp) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByPlaceholder("コードや名称で検索").fill(query);
  await page.getByRole("option", { name: option }).click();
}

export async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
