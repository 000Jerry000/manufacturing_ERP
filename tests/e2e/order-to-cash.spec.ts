import { expect, test } from "@playwright/test";
import { businessToday } from "../../src/lib/format";
import { latestClosingDate } from "../../src/lib/payment-terms";
import { addCalendarDays } from "../../src/lib/work-calendar";
import { DEMO_PASSWORD } from "../support/test-env";
import { isoDate, loginAs, onHand, pick } from "./helpers";

// セイラン医療機器は、末日締めで検収基準。前の月の取引として登録し、締め処理の対象にする
const CUSTOMER = "株式会社セイラン医療機器";
const closing = latestClosingDate(businessToday(), 31);

test("受注から出荷、検収、請求、入金まで", async ({ page }) => {
  test.slow();
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/sales-orders/new");
  await pick(page, "得意先", "C0004", /セイラン/);
  await page.getByLabel("件名").fill("コネクタピンの追加分");
  await page.getByLabel("受注日").fill(addCalendarDays(closing, -10));
  await pick(page, "1行目の製品", "P00012", /P00012/);
  await page.getByLabel("1行目の数量").fill("100");
  await page.getByLabel("1行目の単価").fill("760");
  await page.getByLabel("1行目の納期").fill(isoDate(10));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SO/ })).toBeVisible();
  const orderNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const orderUrl = page.url();
  await page.getByRole("button", { name: "受注を確定" }).click();
  await expect(page.getByText("確定", { exact: true })).toBeVisible();

  // 倉庫: 100 個のうち 60 個を先に出荷する。金額は見えない
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  const before = await onHand(page, "P00012");
  await page.goto("/shipments/waiting");
  await page.getByRole("link", { name: `${orderNumber}の出荷を登録` }).click();
  await page.getByLabel("出荷日").fill(addCalendarDays(closing, -3));
  await page.getByLabel(/の出荷数$/).fill("101");
  await page.getByRole("button", { name: "出荷を登録" }).click();
  await expect(page.getByText(/受注残\(100個\)を超えています/).first()).toBeVisible();
  await page.getByLabel(/の出荷数$/).fill("60");
  await page.getByRole("button", { name: "出荷を登録" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SH/ })).toBeVisible();
  const shipmentNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const shipmentUrl = page.url();
  await expect(page.getByText("検収待ち", { exact: true })).toBeVisible();
  expect(await page.content()).not.toContain("45,600");
  expect(await onHand(page, "P00012")).toBe(before - 60);
  expect((await page.request.get(`${shipmentUrl}/pdf`)).status()).toBe(200);
  expect((await page.request.get(`${shipmentUrl}/pdf?amount=1`)).status()).toBe(403);

  // 経理: 検収の連絡を受けて売上を計上し、値引を登録する
  await loginAs(page, "accounting", DEMO_PASSWORD);
  await page.goto("/sales/acceptance");
  const waiting = page.getByRole("row", { name: shipmentNumber });
  await expect(waiting).toContainText("45,600円");
  await waiting.getByRole("button", { name: "検収を登録" }).click();
  await page.getByRole("dialog").getByLabel("検収日").fill(addCalendarDays(closing, -1));
  await page.getByRole("dialog").getByRole("button", { name: "登録する" }).click();
  // ダイアログが開いている間は背後の表を読み取れないため、完了の通知を待ってから確かめる
  await expect(page.getByText(/検収を登録し、売上「SL.*」を計上しました/)).toBeVisible();
  await expect(page.getByRole("row", { name: shipmentNumber })).toHaveCount(0);
  await page.goto(`/sales?q=${shipmentNumber}`);
  await page.getByRole("link", { name: /^SL/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SL/ })).toBeVisible();
  await page.getByRole("button", { name: "値引を登録" }).click();
  const discount = page.getByRole("dialog");
  await discount.getByLabel("値引日").fill(closing);
  await discount.getByLabel("値引額").fill("50,000");
  await discount.getByLabel("理由").fill("端数の調整");
  await discount.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText(/値引できる金額.*を超えています/).first()).toBeVisible();
  await discount.getByLabel("値引額").fill("600");
  await discount.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("値引: " + CUSTOMER)).toBeVisible();

  // 締め処理: 45,600 − 600 = 45,000 円に、消費税 4,500 円
  await page.goto("/invoices/closing");
  const target = page.getByRole("row", { name: CUSTOMER });
  await expect(target).toContainText("49,500円");
  await page.getByRole("checkbox", { name: "すべての得意先を選択" }).uncheck();
  await target.getByRole("checkbox").check();
  await page.getByRole("button", { name: "選択した1件の請求を作成" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^IV/ })).toBeVisible();
  const invoiceNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const invoiceUrl = page.url();
  expect((await page.request.get(`${invoiceUrl}/pdf`)).status()).toBe(200);
  await page.goto("/invoices/receivables");
  await expect(page.getByRole("row", { name: CUSTOMER })).toContainText("49,500円");

  // 振込手数料 440 円を差し引いた入金で、請求の全額を消し込む
  await page.goto(invoiceUrl);
  await page.getByRole("link", { name: "入金を登録" }).click();
  await expect(page.getByLabel("入金額")).toHaveValue("49,500");
  await page.getByLabel("入金額").fill("49,060");
  await page.getByRole("button", { name: "入金を登録" }).click();
  await expect(page.getByText("消込額の合計が、入金額と振込手数料の合計を超えています")).toBeVisible();
  await page.getByLabel("振込手数料").fill("440");
  await page.getByRole("button", { name: "期限の早い請求から充てる" }).click();
  await expect(page.getByLabel(`${invoiceNumber}の消込額`)).toHaveValue("49,500");
  await page.getByRole("button", { name: "入金を登録" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^RC/ })).toBeVisible();
  await expect(page.getByText("消込済", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: invoiceNumber }).click();
  await expect(page.getByText("入金済", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "請求取消" })).toHaveCount(0);
  await page.goto("/invoices/receivables");
  await expect(page.getByRole("row", { name: CUSTOMER })).toHaveCount(0);

  // 営業: 残りの 40 個は不要になったため、打ち切って受注を完了にする
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto(orderUrl);
  await expect(page.getByRole("link", { name: shipmentNumber })).toBeVisible();
  await page.getByRole("button", { name: "残りを打ち切る" }).click();
  await page.getByLabel("打ち切りの理由").fill("先方の設計変更");
  await page.getByRole("button", { name: "打ち切る", exact: true }).click();
  await expect(page.getByText("出荷完了", { exact: true })).toBeVisible();
  await expect(page.getByText(/理由: 先方の設計変更/)).toBeVisible();
});
