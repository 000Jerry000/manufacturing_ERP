import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { isoDate, loginAs, pick } from "./helpers";

// 出荷基準の得意先。10 個のうち 4 個を先に出荷し、その分だけを請求する
const CUSTOMER = "C0003";

test("値引のある見積を差し戻しから直し、分けて出荷して都度請求する", async ({ page }) => {
  test.slow();
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/quotations/new");
  await pick(page, "得意先", CUSTOMER, /C0003/);
  await page.getByLabel("件名").fill("バルブスプールの補用品");
  await pick(page, "1行目の製品", "P00003", /P00003/);
  await page.getByLabel("1行目の数量").fill("10");
  await page.getByLabel("1行目の単価").fill("3,900");
  await page.getByLabel("1行目の値引率").fill("120");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("100以下で入力してください")).toBeVisible();
  await page.getByLabel("1行目の値引率").fill("10");
  // 39,000 円の 10% 引きは 35,100 円、税込 38,610 円
  await expect(page.getByTestId("document-total")).toHaveText("38,610円");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Q/ })).toBeVisible();
  const quotationUrl = page.url();
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();

  await loginAs(page, "management", DEMO_PASSWORD);
  await page.goto(quotationUrl);
  await page.getByRole("button", { name: "差し戻す" }).click();
  await page.getByLabel("差し戻しの理由").fill("値引は5%までにしてください");
  await page.getByRole("dialog").getByRole("button", { name: "差し戻す" }).click();
  await expect(page.getByText("差戻し", { exact: true })).toBeVisible();

  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto(quotationUrl);
  await expect(page.getByText(/値引は5%までにしてください/).first()).toBeVisible();
  await page.getByRole("link", { name: "編集" }).click();
  await expect(page.getByLabel("1行目の値引率")).toHaveValue("10");
  await page.getByLabel("1行目の値引率").fill("5");
  await expect(page.getByTestId("document-total")).toHaveText("40,755円");
  await page.getByRole("button", { name: /保存|更新/ }).click();
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();

  await loginAs(page, "management", DEMO_PASSWORD);
  await page.goto(quotationUrl);
  await page.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByText("承認済", { exact: true })).toBeVisible();

  // 値引率を引き継いで受注にする
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto(quotationUrl);
  await page.getByRole("link", { name: "受注を登録" }).click();
  await expect(page.getByLabel("1行目の値引率")).toHaveValue("5");
  await page.getByLabel("1行目の納期").fill(isoDate(14));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SO/ })).toBeVisible();
  const orderNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const orderUrl = page.url();
  await page.getByRole("button", { name: "受注を確定" }).click();
  await expect(page.getByText("確定", { exact: true })).toBeVisible();

  await loginAs(page, "warehouse", DEMO_PASSWORD);
  await page.goto("/shipments/waiting");
  await page.getByRole("link", { name: `${orderNumber}の出荷を登録` }).click();
  await page.getByLabel(/の出荷数$/).fill("4");
  await page.getByRole("button", { name: "出荷を登録" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SH/ })).toBeVisible();
  const shipmentNumber = await page.getByRole("heading", { level: 1 }).innerText();

  // 4 個分の 14,820 円に、消費税 1,482 円
  await loginAs(page, "accounting", DEMO_PASSWORD);
  await page.goto(`/sales?q=${shipmentNumber}`);
  await page.getByRole("link", { name: /^SL/ }).click();
  await page.getByRole("link", { name: "都度請求" }).click();
  await expect(page.getByTestId("invoice-total")).toHaveText("16,302円");
  await page.getByLabel("支払期限").fill(isoDate(-1));
  await page.getByRole("button", { name: "選択した1件の売上を請求" }).click();
  await expect(page.getByText("請求日以降の日付を入力してください").first()).toBeVisible();
  await page.getByLabel("支払期限").fill(isoDate(10));
  await page.getByRole("button", { name: "選択した1件の売上を請求" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^IV/ })).toBeVisible();
  const invoiceNumber = await page.getByRole("heading", { level: 1 }).innerText();
  expect((await page.request.get(`${page.url()}/pdf`)).status()).toBe(200);

  // 一部だけ入金があり、残りが未回収のまま残る
  await page.getByRole("link", { name: "入金を登録" }).click();
  await page.getByLabel("入金額").fill("10,000");
  await page.getByLabel(`${invoiceNumber}の消込額`).fill("10,000");
  await page.getByRole("button", { name: "入金を登録" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^RC/ })).toBeVisible();
  await page.goto(`/invoices?type=INDIVIDUAL&q=${CUSTOMER}`);
  const invoice = page.getByRole("row", { name: invoiceNumber });
  await expect(invoice).toContainText("一部入金");
  await expect(invoice).toContainText("6,302円");

  // 営業: 受注残と、得意先の取引を確認する
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto(orderUrl);
  // 受注数 10、出荷済 4、受注残 6
  const progress = page.getByRole("table").filter({ hasText: "受注残" });
  await expect(progress.getByRole("cell", { name: /^\d+ ?個$/ })).toHaveText([/^10/, /^0/, /^4/, /^6/]);
  await page.goto(`/customers?q=${CUSTOMER}`);
  await page.getByRole("main").getByRole("link", { name: "トオノセ油圧工業株式会社" }).click();
  await expect(page.getByText(invoiceNumber)).toBeVisible();

  // 経営分析の権限がない営業も、売上の集計は確認して出力できる
  await page.goto("/sales/summary");
  await expect(page.getByText("年度別の売上(全期間)")).toBeVisible();
  const link = page.getByRole("link", { name: "年度別の売上(全期間)をCSVで出力" });
  const csv = await page.request.get((await link.getAttribute("href"))!);
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("(進行中)");
  expect(await page.content()).not.toContain("粗利");
  // 受注を見られるので受注残の表も出力できるが、原価と経営ダッシュボードの表は出力できない
  const table = async (key: string) => (await page.request.get(`/reports/export?table=${key}`)).status();
  expect(await table("backlog-by-customer")).toBe(200);
  expect(await table("costs-by-product")).toBe(403);
  expect(await table("management-by-month")).toBe(403);
});
