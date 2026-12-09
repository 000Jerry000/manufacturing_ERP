import { type Page, test as base, expect } from "@playwright/test";

export { expect };

/**
 * どの画面テストでも、画面のプログラムのエラー、コンソールのエラー、サーバーのエラーが出たら失敗にする。
 * 断られることを確かめる通信(401、403、404、422)は、ブラウザーがコンソールに出すため、ここでは数えない。
 */
export const test = base.extend<{ watchErrors: void; expectedError: RegExp | null }>({
  /** テストがわざと起こすエラー。test.use で、そのテストだけに指定する */
  expectedError: [null, { option: true }],
  watchErrors: [
    async ({ context, expectedError }, use) => {
      const problems: string[] = [];
      context.on("weberror", (error) => problems.push(`${error.page()?.url()} ${error.error().message}`));
      context.on("console", (message) => {
        if (message.type() !== "error" || message.text().startsWith("Failed to load resource")) return;
        problems.push(`${message.page()?.url()} ${message.text()}`);
      });
      context.on("response", (response) => {
        if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`);
      });
      await use();
      expect(problems.filter((problem) => !expectedError?.test(problem)), "画面かサーバーのエラー").toEqual([]);
    },
    { auto: true },
  ],
});

export async function submitLogin(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("ログインID(メールアドレス)").fill(email);
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
}

export async function login(page: Page, email: string, password: string) {
  await submitLogin(page, email, password);
  // サーバーを起動した直後の 1 回目は、パスワードの照合とホームの読み込みに時間がかかる
  await expect(page.getByRole("heading", { name: /お疲れさまです/ })).toBeVisible({ timeout: 15_000 });
}

/** 検索して選ぶ入力欄から 1 件を選ぶ */
export async function pick(page: Page, label: string, query: string, option: RegExp) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByPlaceholder("コードや名称で検索").fill(query);
  await page.getByRole("option", { name: option }).click();
  // 続けて別の欄を開くときに、閉じかけの候補と取り違えないようにする
  await expect(page.getByPlaceholder("コードや名称で検索")).toHaveCount(0);
}

export async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

type Cookies = Awaited<ReturnType<ReturnType<Page["context"]>["cookies"]>>;
const sessions = new Map<string, Cookies>();

/** 利用者を切り替える。ログインの試行回数の制限にかからないよう、2 回目からは同じセッションを使う */
export async function loginAs(page: Page, account: string, password: string) {
  const context = page.context();
  await context.clearCookies();
  const cookies = sessions.get(account);
  if (cookies) {
    await context.addCookies(cookies);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /お疲れさまです/ })).toBeVisible();
    return;
  }
  await login(page, `${account}@arctech.example`, password);
  sessions.set(account, await context.cookies());
}

/** メインメニューのグループを開いて、画面を選ぶ */
export async function openFromMenu(page: Page, group: string, item: string) {
  const menu = page.getByRole("navigation", { name: "メインメニュー" });
  await menu.getByRole("button", { name: group, exact: true }).click();
  await menu.getByRole("link", { name: item, exact: true }).click();
}

/** 今日から days 日後の日付(日本時間) */
export const isoDate = (days: number) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date(Date.now() + days * 86_400_000));

/** 在庫照会の CSV から、手持ちの在庫数を読み取る */
export async function onHand(page: Page, code: string): Promise<number> {
  const csv = await (await page.request.get(`/inventory/export?q=${code}`)).text();
  const [header, row] = csv.split(/\r?\n/).map((line) => line.replaceAll('"', "").split(","));
  expect(row).toContain(code);
  return Number(row![header!.indexOf("手持ち")]);
}
