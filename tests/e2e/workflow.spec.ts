import type { Route } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { expect, isoDate, loginAs, pick, test } from "./helpers";

test("受注から生産を計画し、不足する材料の購買依頼を、製造指示から作る", async ({ page }) => {
  test.slow();
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/sales-orders/new");
  await pick(page, "得意先", "C0011", /フタバネ/);
  await page.getByLabel("件名").fill("プレートの量産");
  await pick(page, "1行目の製品", "P00018", /P00018/);
  await page.getByLabel("1行目の数量").fill("100");
  await page.getByLabel("1行目の納期").fill(isoDate(60));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SO/ })).toBeVisible();
  const salesUrl = page.url();
  await page.getByRole("button", { name: "受注を確定" }).click();
  await expect(page.getByText("確定", { exact: true })).toBeVisible();

  // 受注の画面から計画に進む。100 個 × 1.9kg × 1.1 = 209kg に対して、在庫は 90kg
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto(salesUrl);
  await page.getByRole("link", { name: "生産を計画" }).click();
  await expect(page.getByLabel("数量")).toHaveValue("100");
  await page.getByRole("button", { name: "計画を登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^MO/ })).toBeVisible();
  const productionNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const productionUrl = page.url();
  await expect(page.getByRole("row", { name: /M00009/ })).toContainText("不足");
  await page.getByRole("button", { name: "不足分の購買依頼を作成" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "作成する" }).click();
  await expect(page.getByText("購買依頼を作成しました")).toBeVisible();

  // 作成した購買依頼が開く
  await expect(page.getByRole("heading", { level: 1, name: /^PR/ })).toBeVisible();
  const requestNumber = await page.getByRole("heading", { level: 1 }).innerText();
  await expect(page.getByRole("row", { name: /S50C/ })).toBeVisible();

  // 依頼した分は手配の途中として数えるため、同じ不足から 2 件目は作れない
  await page.getByRole("link", { name: new RegExp(productionNumber) }).click();
  await expect(page).toHaveURL(productionUrl);
  await expect(page.getByRole("link", { name: requestNumber })).toBeVisible();
  await expect(page.getByRole("button", { name: "不足分の購買依頼を作成" })).toHaveCount(0);

  await page.goto(salesUrl);
  const flow = page.getByRole("region", { name: "見積から入金までの流れ" });
  await expect(flow.getByRole("listitem").filter({ hasText: "生産" }).getByLabel("進行中")).toBeVisible();
});

test.describe("通信の失敗", () => {
  test.use({ expectedError: /Failed to fetch/ });

  test("入金: 空欄では登録できず、応答が届かずに押し直しても、二重に登録しない", async ({ page }) => {
    await loginAs(page, "accounting", DEMO_PASSWORD);
    await page.goto("/payments/new");
    await pick(page, "得意先", "C0007", /C0007/);
    await expect(page).toHaveURL(/customer=/);
    await page.getByLabel("振込名義").fill("ニジュウカクニン");
    await page.getByRole("button", { name: "入金を登録" }).click();
    await expect(page.getByText("入金額を入力してください")).toBeVisible();
    await page.getByLabel("入金額").fill("12,345");

    // サーバーには届き、応答だけが届かない
    let sent = 0;
    const loseResponse = async (route: Route) => {
      if (route.request().method() !== "POST") return route.fallback();
      sent += 1;
      await route.fetch();
      await route.abort();
    };
    await page.route("**/payments/new**", loseResponse);
    await page.getByRole("button", { name: "入金を登録" }).click();
    await expect(page.getByText(/サーバーと通信できませんでした/).first()).toBeVisible();
    expect(sent).toBe(1);
    await page.unroute("**/payments/new**", loseResponse);

    await page.getByRole("button", { name: "入金を登録" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^RC/ })).toBeVisible();
    const number = await page.getByRole("heading", { level: 1 }).innerText();
    await expect(page.getByText("ニジュウカクニン")).toBeVisible();
    const csv = await (await page.request.get("/payments/export")).text();
    const rows = csv.split(/\r?\n/).filter((row) => /12,?345/.test(row));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(number);
  });
});
