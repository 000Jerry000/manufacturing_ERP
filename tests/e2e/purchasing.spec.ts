import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { isoDate, loginAs, pick } from "./helpers";

test("受注を生産計画にし、不足した材料を発注して入荷するまで", async ({ page }) => {
  test.slow();
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/sales-orders/new");
  await pick(page, "得意先", "C0005", /ミドウ/);
  await page.getByLabel("件名").fill("フランジの量産");
  await pick(page, "1行目の製品", "P00008", /P00008/);
  await page.getByLabel("1行目の数量").fill("60");
  await page.getByLabel("1行目の納期").fill(isoDate(60));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SO/ })).toBeVisible();
  const salesNumber = await page.getByRole("heading", { level: 1 }).innerText();
  await page.getByRole("button", { name: "受注を確定" }).click();
  await expect(page.getByText("確定", { exact: true })).toBeVisible();

  // 生産管理: 受注から計画を作り、製造指示を発行する
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto("/production-plans/orders");
  await page.getByRole("row", { name: new RegExp(salesNumber) }).getByRole("link", { name: "計画を作成" }).click();
  await expect(page.getByLabel("数量")).toHaveValue("60");
  await page.getByRole("button", { name: "日程・負荷・部材を確認" }).click();
  await expect(page.getByRole("cell", { name: /表面処理/ })).toBeVisible();
  await page.getByRole("button", { name: "計画を登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^MO/ })).toBeVisible();
  const productionNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const productionUrl = page.url();
  await page.getByRole("button", { name: "製造指示を発行" }).click();
  await page.getByRole("button", { name: "発行する" }).click();
  await expect(page.getByText("指示済", { exact: true })).toBeVisible();
  // 60 個 × 0.85kg × 1.1 = 56.1kg に対して、在庫は 45kg
  await expect(page.getByRole("row", { name: /M00023/ })).toContainText("不足");
  expect((await page.request.get(`${productionUrl}/pdf`)).status()).toBe(200);

  // 購買: 不足から発注を作り、承認を申請する
  await loginAs(page, "purchasing", DEMO_PASSWORD);
  await page.goto("/production-plans/requirements");
  // はじめは急ぐ材料だけが選ばれているため、いったんすべて選んでから外す
  await page.getByLabel("すべての材料を選択").check();
  await page.getByLabel("すべての材料を選択").uncheck();
  await page.getByLabel(/^M00023 .*を選択$/).check();
  await page.getByLabel("M00023の手配する数").fill("60");
  await page.getByRole("button", { name: "選択した1件の発注を作成" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^PO/ })).toBeVisible();
  const purchaseNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const purchaseUrl = page.url();
  await expect(page.getByRole("row", { name: /A7075/ })).toContainText(/60\s*kg/);
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "承認する" })).toHaveCount(0);

  await loginAs(page, "management", DEMO_PASSWORD);
  await page.goto(purchaseUrl);
  await page.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByText("発注済", { exact: true })).toBeVisible();

  // 倉庫: 単価を見ずに、入荷を登録できる
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  await page.goto(purchaseUrl);
  await expect(page.getByRole("columnheader", { name: "入荷済" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "単価" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "注文書" })).toHaveCount(0);
  expect((await page.request.get(`${purchaseUrl}/pdf`)).status()).toBe(403);
  const csv = await (await page.request.get("/purchase-orders/export")).text();
  expect(csv).toContain(purchaseNumber);
  expect(csv).not.toContain("合計(税込)");

  await page.goto("/goods-receipts/expected");
  await page.getByRole("row", { name: new RegExp(purchaseNumber) }).getByRole("link", { name: "入荷を登録" }).click();
  await page.getByLabel(/の納品数$/).fill("60");
  await page.getByLabel(/の返品数$/).fill("10");
  await page.getByRole("button", { name: "入荷を登録" }).click();
  await expect(page.getByText("返品の理由を入力してください")).toBeVisible();
  await page.getByLabel(/の返品の理由$/).fill("表面に傷");
  await page.getByRole("button", { name: "入荷を登録" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^GR/ })).toBeVisible();

  // 在庫: 45 + 50 = 95kg になり、台帳に残る
  await page.goto("/inventory?q=M00023");
  await expect(page.getByRole("row", { name: /M00023/ })).toContainText(/95\s*kg/);
  await expect(page.getByRole("columnheader", { name: "在庫金額" })).toHaveCount(0);
  await page.getByRole("link", { name: "M00023" }).click();
  await expect(page.getByRole("row", { name: /入荷.*\+50/ })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(productionNumber) })).toBeVisible();

  // 在庫の調整
  await page.getByRole("button", { name: "在庫を調整" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("数量").fill("1000");
  await dialog.getByLabel("理由").fill("試し削りに使用");
  await dialog.getByRole("button", { name: "調整を登録" }).click();
  await expect(page.getByText(/在庫が不足しています/)).toBeVisible();
  await dialog.getByLabel("数量").fill("5");
  await dialog.getByRole("button", { name: "調整を登録" }).click();
  await expect(page.getByRole("row", { name: /在庫調整.*-5/ })).toBeVisible();
});
