import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { isoDate, loginAs, pick } from "./helpers";

const slashed = (iso: string) => iso.replaceAll("-", "/");

test("一覧: 並べ替え、列の切り替え、選んだ行の出力", async ({ page }) => {
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/customers");
  const header = page.getByRole("columnheader", { name: "コード" });
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await header.getByRole("link").click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(page).toHaveURL(/dir=desc/);

  // 隠した列は、開き直しても隠れたままになる
  const phone = page.getByRole("columnheader", { name: "電話番号" });
  await expect(phone).toBeVisible();
  await page.getByRole("button", { name: "表示する列" }).click();
  await page.getByRole("menuitemcheckbox", { name: "電話番号" }).click();
  await page.keyboard.press("Escape");
  await expect(phone).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("columnheader", { name: "コード" })).toBeVisible();
  await expect(phone).toHaveCount(0);
  await page.getByRole("button", { name: /表示する列/ }).click();
  await page.getByRole("menuitem", { name: "すべての列を表示" }).click();
  await expect(phone).toBeVisible();

  // 選ぶと、件数と、選んだ行だけの出力に変わる
  const rows = page.getByRole("table").locator("tbody").getByRole("row");
  await rows.nth(0).getByRole("checkbox").click();
  await rows.nth(1).getByRole("checkbox").click();
  await expect(page.getByText("2件を選択中")).toBeVisible();
  const href = await page.getByRole("link", { name: "選択した行をCSVで出力" }).getAttribute("href");
  const csv = (await (await page.request.get(href!)).text()).trim().split("\r\n");
  expect(csv).toHaveLength(3);
  expect(csv[1]).toContain((await rows.nth(0).getByRole("cell").nth(1).innerText()).trim());

  await page.getByRole("checkbox", { name: "このページの行をすべて選択" }).click();
  await expect(page.getByText(`${await rows.count()}件を選択中`)).toBeVisible();
  await page.getByRole("button", { name: "選択を解除" }).click();
  await expect(page.getByText(/件を選択中/)).toHaveCount(0);
});

test("一覧: 選んだ得意先をまとめて停止し、再開する", async ({ page }) => {
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/customers?status=all");
  const rows = page.getByRole("table").locator("tbody").getByRole("row");
  const codes = await Promise.all([0, 1].map((row) => rows.nth(row).getByRole("cell").nth(1).innerText()));
  const rowOf = (code: string) => page.getByRole("row", { name: new RegExp(code) });

  const steps = [
    ["停止", "取引停止"],
    ["再開", "取引中"],
  ] as const;
  for (const [action, done] of steps) {
    for (const code of codes) await rowOf(code).getByRole("checkbox").click();
    await page.getByRole("button", { name: new RegExp(`^${action}`) }).click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog).toContainText(`2件をまとめて${action}しますか?`);
    for (const code of codes) await expect(dialog).toContainText(code);
    await dialog.getByRole("button", { name: `${action}する` }).click();
    for (const code of codes) await expect(rowOf(code)).toContainText(done);
    await expect(page.getByText(/件を選択中/)).toHaveCount(0);
  }
});

test("入力: 日付の読み取りとカレンダー、桁区切り、保存していない内容の確認", async ({ page }) => {
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/quotations/new");
  const date = page.getByLabel("見積日");
  const today = isoDate(0);
  await date.fill(today.replaceAll("-", ""));
  await date.press("Tab");
  await expect(date).toHaveValue(slashed(today));

  // 実在しない日付は、そのまま残してエラーにする
  await date.fill("2026/2/30");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(date).toHaveValue("2026/2/30");
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText(/入力内容に確認が必要な項目が\d+件あります/)).toBeVisible();

  // カレンダーから選ぶ
  await date.locator("..").getByRole("button", { name: "カレンダーを開く" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "今日" }).click();
  await expect(date).toHaveValue(slashed(today));

  const price = page.getByLabel("1行目の単価");
  await price.fill("１２３４５６７");
  await price.press("Tab");
  await expect(price).toHaveValue("1,234,567");
  await pick(page, "得意先", "C0003", /C0003/);

  // メニューで移動しようとすると確認し、とどまれば内容は残る
  const menu = page.getByRole("navigation", { name: "メインメニュー" });
  const orders = menu.getByRole("link", { name: "受注", exact: true });
  await orders.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("保存せずに移動しますか?");
  await dialog.getByRole("button", { name: "入力に戻る" }).click();
  await expect(price).toHaveValue("1,234,567");
  await orders.click();
  await dialog.getByRole("button", { name: "保存せずに移動" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("受注");
});

test("メニュー: 細くした状態を覚え、アイコンから画面を開ける", async ({ page }) => {
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.getByRole("button", { name: "メニューを細くする" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "メニューを広げる" })).toBeVisible();
  await page.getByRole("button", { name: "販売管理" }).click();
  await page.getByRole("menuitem", { name: "見積" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("見積");
  await page.getByRole("button", { name: "メニューを広げる" }).click();
  const menu = page.getByRole("navigation", { name: "メインメニュー" });
  await expect(menu.getByRole("link", { name: "見積", exact: true })).toHaveAttribute("aria-current", "page");
});

test("読み込み中の表示: 遅い画面から前の画面へすぐに戻っても、残らない", async ({ page }) => {
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/customers");
  await page.route("**/customers/new**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  const main = page.getByRole("main");
  await page.getByRole("link", { name: "得意先を登録" }).click();
  await expect(main).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("table")).toBeHidden();
  await expect(page.getByRole("button", { name: "登録する" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(main).toHaveAttribute("aria-busy", "false");
});

test.describe("スマートフォン", () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

  test("引き出すメニュー、カードの一覧、横にはみ出さない入力", async ({ page }) => {
    await loginAs(page, "sales", DEMO_PASSWORD);
    await page.getByRole("button", { name: "メニューを開く" }).click();
    const menu = page.getByRole("dialog");
    await menu.getByRole("button", { name: "販売管理" }).click();
    await menu.getByRole("link", { name: "得意先" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("得意先");
    await expect(menu).toHaveCount(0);

    // 見出しの行の代わりに、並べ替えのメニューを使う
    await expect(page.getByRole("columnheader", { name: "コード" })).toBeHidden();
    await page.getByRole("button", { name: "コード" }).click();
    await page.getByRole("menuitem", { name: /得意先名/ }).click();
    await expect(page).toHaveURL(/sort=/);

    for (const path of ["/", "/customers", "/quotations/new", "/sales-orders"]) {
      await page.goto(path);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, path).toBeLessThanOrEqual(390);
    }
  });
});
