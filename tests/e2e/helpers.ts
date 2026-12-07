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
