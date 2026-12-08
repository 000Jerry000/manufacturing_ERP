import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, loginAs } from "./helpers";

// ほかのテスト(入荷、受注から入金まで)で登録したデータも集計の対象になる
test("ダッシュボードの件数が、リンク先の一覧の件数と一致する", async ({ page }) => {
  await loginAs(page, "admin", DEMO_PASSWORD);
  await expect(page.getByRole("figure", { name: "月別の売上高と粗利" })).toBeVisible();
  const tiles = page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("link") });
  const counts: { label: string; href: string; count: number }[] = [];
  for (const tile of await tiles.all()) {
    const [label, value] = (await tile.innerText()).split("\n").filter(Boolean);
    const count = value?.match(/^(\d+)件$/)?.[1];
    const href = await tile.getByRole("link").first().getAttribute("href");
    // 工程の一覧だけは、ページに分けずにすべて表示する
    if (count && href && !href.startsWith("/processes")) counts.push({ label: label!, href, count: Number(count) });
  }
  expect(counts.length).toBeGreaterThanOrEqual(5);
  for (const { label, href, count } of counts) {
    await page.goto(href);
    const summary = page.getByText(/^全 [\d,]+ 件中/);
    const shown = (await summary.count()) > 0 ? (await summary.innerText()).match(/^全 ([\d,]+) 件/)![1] : "0";
    expect(Number(shown!.replaceAll(",", "")), label).toBe(count);
  }
});

test("経営分析の期間を切り替え、表と同じ内容を出力できる", async ({ page }) => {
  await loginAs(page, "accounting", DEMO_PASSWORD);
  await page.goto("/analysis/sales");
  await choose(page, "集計する期間", "直近6か月");
  await page.getByRole("button", { name: "表示" }).click();
  await expect(page).toHaveURL(/period=/);
  const table = page.getByRole("table").filter({ hasText: "合計" }).first();
  // 見出しと合計の行を除くと、6 か月分になる
  await expect(table.getByRole("row")).toHaveCount(8);
  const link = page.getByRole("link", { name: "月別の売上をCSVで出力" });
  const csv = await (await page.request.get((await link.getAttribute("href"))!)).text();
  expect(csv.trim().split(/\r?\n/)).toHaveLength(7);

  for (const [name, title] of [
    ["受注", "受注の分析"],
    ["生産", "生産の分析"],
    ["購買", "購買の分析"],
    ["在庫", "在庫の分析"],
    ["売掛金", "売掛金の分析"],
    ["労務", "労務の分析"],
    ["原価", "原価の分析"],
  ] as const) {
    await page.getByRole("navigation", { name: "分析の切り替え" }).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  }
});

test("経営ダッシュボードの数字から、元になった分析を開ける", async ({ page }) => {
  await loginAs(page, "management", DEMO_PASSWORD);
  await page.getByRole("navigation", { name: "メインメニュー" }).getByRole("link", { name: "経営ダッシュボード" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("経営ダッシュボード");
  for (const name of ["売上高と粗利", "不良率", "製造原価の見込みと実際", "1人あたりの残業時間"]) {
    await expect(page.getByRole("figure", { name })).toBeVisible();
  }
  await page.getByRole("main").getByRole("link", { name: /原価の差異率/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("原価の分析");

  // 期間を変えて、Excel でも出力できる
  await page.goto("/management?period=RECENT_6");
  const link = page.getByRole("link", { name: "月別の主な指標をExcelで出力" });
  const file = await page.request.get((await link.getAttribute("href"))!);
  expect(file.headers()["content-type"]).toContain("spreadsheetml");
});

test("帳票: 期間を月で指定し、数字を確かめて、まとめて Excel と PDF で出力する", async ({ page }) => {
  await loginAs(page, "accounting", DEMO_PASSWORD);
  await page.getByRole("navigation", { name: "メインメニュー" }).getByRole("link", { name: "帳票" }).click();
  await page.getByRole("main").getByRole("link", { name: "月次売上報告書" }).click();
  await expect(page.getByRole("figure", { name: "売上高の前年同月との比較" })).toBeVisible();

  await choose(page, "集計する期間", "月を指定");
  const months = page.getByRole("combobox", { name: "始まりの月" });
  await months.click();
  // 新しい順に並ぶので、4 つ目は 3 か月前
  const label = await page.getByRole("option").nth(3).innerText();
  await page.getByRole("option").nth(3).click();
  await page.getByRole("button", { name: "表示" }).click();
  await expect(page).toHaveURL(/period=CUSTOM/);
  const table = page.getByRole("table").first();
  // 見出しと合計の行を除くと、4 か月分になる
  await expect(table.getByRole("row")).toHaveCount(6);
  await expect(table.getByRole("row").nth(1)).toContainText(label);

  for (const [name, type] of [
    ["まとめてExcel出力", "spreadsheetml"],
    ["まとめてPDF出力", "application/pdf"],
  ] as const) {
    const href = (await page.getByRole("link", { name }).getAttribute("href"))!;
    expect(href).toContain("period=CUSTOM");
    const file = await page.request.get(href);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-type"]).toContain(type);
  }
});

test("導入前の売上: 登録した月を、前年との比較に使う", async ({ page }) => {
  await loginAs(page, "accounting", DEMO_PASSWORD);
  await page.goto("/sales/prior?dir=asc");
  const first = page.getByRole("row").nth(1);
  const month = (await first.getByRole("cell").first().innerText()).trim();
  await first.getByRole("button", { name: "変更" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`${month}の売上の変更`);
  await dialog.getByLabel("売上高(税抜)").fill("7,654,300");
  await dialog.getByRole("button", { name: "変更を保存" }).click();
  await expect(first).toContainText("7,654,300円");

  // 1 年後の月の帳票で、前年同月の売上高になる
  const [, year, number] = month.match(/^(\d+)年(\d+)月$/)!;
  const next = `${Number(year) + 1}-${number!.padStart(2, "0")}`;
  await page.goto(`/reports/monthly-sales?period=CUSTOM&from=${next}&to=${next}`);
  await expect(page.getByRole("table").nth(1).getByRole("row").nth(1)).toContainText("7,654,300");

  // 原価を見られない営業は、売上高だけを確認でき、登録はできない
  await loginAs(page, "sales", DEMO_PASSWORD);
  await page.goto("/sales/prior?dir=asc");
  await expect(first).toContainText("7,654,300円");
  await expect(page.getByRole("columnheader", { name: "売上原価" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "導入前の売上を登録" })).toHaveCount(0);
});
