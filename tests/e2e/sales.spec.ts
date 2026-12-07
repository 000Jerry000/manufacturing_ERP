import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { login, pick } from "./helpers";

const isoDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test("見積を作成し、承認を経て受注に変える", async ({ page }) => {
  test.slow();
  await login(page, "sales@arctech.example", DEMO_PASSWORD);
  await page.goto("/quotations");
  await page.getByRole("link", { name: "見積を作成" }).click();

  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("件名を入力してください")).toBeVisible();
  await expect(page.getByText("品名を入力するか、製品を選択してください")).toBeVisible();

  // 得意先を選ぶと、取引条件が入る
  await pick(page, "得意先", "C0002", /アオミネ/);
  await expect(page.getByLabel("支払条件")).not.toHaveValue("");
  await page.getByLabel("件名").fill("搬送ユニット用部品");
  await pick(page, "1行目の製品", "P00001", /P00001/);
  await page.getByLabel("1行目の数量").fill("10");
  await page.getByLabel("1行目の単価").fill("1,250.5");
  await page.getByRole("button", { name: "明細を追加" }).click();
  await page.getByLabel("2行目の品名").fill("特注ブラケット");
  await page.getByLabel("2行目の数量").fill("3");
  await page.getByLabel("2行目の単価").fill("333.35");
  // 12,505 + 1,000 = 13,505 円に消費税 1,350 円(切り捨て)
  await expect(page.getByTestId("document-total")).toHaveText("14,855円");
  await page.getByRole("button", { name: "登録する" }).click();

  await expect(page.getByRole("heading", { level: 1, name: /^Q\d{4}-\d{4}$/ })).toBeVisible();
  const number = await page.getByRole("heading", { level: 1 }).innerText();
  const quotationUrl = page.url();
  await expect(page.getByText("14,855円")).toBeVisible();

  // 見積書の PDF
  const pdf = await page.request.get(`${quotationUrl}/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "承認する" })).toHaveCount(0);

  // 経営層が通知から開いて承認する
  await page.context().clearCookies();
  await login(page, "management@arctech.example", DEMO_PASSWORD);
  await page.getByRole("button", { name: /通知/ }).click();
  await page.getByRole("button", { name: new RegExp(`見積の承認依頼.*${number}`) }).click();
  await expect(page).toHaveURL(quotationUrl);
  await page.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByText("承認済", { exact: true })).toBeVisible();

  await page.context().clearCookies();
  await login(page, "sales@arctech.example", DEMO_PASSWORD);
  await page.goto(quotationUrl);
  await page.getByRole("button", { name: "提出済にする" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "提出済にする" }).click();
  await expect(page.getByText("提出済", { exact: true })).toBeVisible();

  // 見積の内容を引き継いで受注を登録する。新規品には製品を割り当てる
  await page.getByRole("link", { name: "受注を登録" }).click();
  await expect(page.getByText("製品マスタにない新規品が含まれています")).toBeVisible();
  await expect(page.getByLabel("1行目の単価")).toHaveValue("1250.5");
  await page.getByLabel("得意先注文番号").fill("AO-7788");
  await page.getByLabel("1行目の納期").fill(isoDate(30));
  await page.getByLabel("2行目の納期").fill(isoDate(45));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("製品を選択してください")).toBeVisible();
  await pick(page, "2行目の製品", "P00002", /P00002/);
  await expect(page.getByLabel("2行目の単価")).toHaveValue("333.35");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^SO\d{4}-\d{4}$/ })).toBeVisible();
  const orderUrl = page.url();
  await page.getByRole("button", { name: "受注を確定" }).click();
  await expect(page.getByText("確定", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: new RegExp(number) }).click();
  await expect(page.getByText("受注", { exact: true }).last()).toBeVisible();

  // 一覧の絞り込みと、Excel 出力
  await page.goto("/sales-orders?q=AO-7788");
  await expect(page.getByRole("link", { name: /^SO/ })).toHaveCount(1);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Excel" }).click();
  const file = await readFile(await (await download).path());
  expect(file.subarray(0, 2).toString()).toBe("PK");

  // 倉庫は受注を見られるが、金額と注文請書は見られない
  await page.context().clearCookies();
  await login(page, "warehouse@arctech.example", DEMO_PASSWORD);
  await page.goto(orderUrl);
  await expect(page.getByText("AO-7788")).toBeVisible();
  const html = await page.content();
  for (const hidden of ["14,855", "14855", "1,250.5", "1250.5"]) expect(html, hidden).not.toContain(hidden);
  expect((await page.request.get(`${orderUrl}/pdf`)).status()).toBe(403);
  const csv = await (await page.request.get("/sales-orders/export?q=AO-7788")).text();
  expect(csv).toContain("AO-7788");
  expect(csv).not.toMatch(/合計|13505/);
});
