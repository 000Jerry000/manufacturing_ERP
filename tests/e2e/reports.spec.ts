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
  await page.goto("/reports");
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
  ] as const) {
    await page.getByRole("navigation", { name: "分析の切り替え" }).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  }
});
