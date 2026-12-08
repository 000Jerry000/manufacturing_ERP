import { expect, test } from "@playwright/test";
import { businessToday } from "../../src/lib/format";
import { addMonths } from "../../src/lib/work-calendar";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, loginAs, onHand } from "./helpers";

test("棚卸で数えた差異が、承認すると在庫に反映される", async ({ page }) => {
  // ロットごとにすべて数えるため、標準の制限時間では足りないことがある
  test.slow();
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  const before = await onHand(page, "P00012");
  await page.goto("/stocktakes/new");
  await choose(page, "倉庫", "製品倉庫");
  await page.getByRole("button", { name: "棚卸を始める" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^ST/ })).toBeVisible();
  const number = await page.getByRole("heading", { level: 1 }).innerText();
  const url = page.url();
  expect((await page.request.get(`${url}/pdf`)).status()).toBe(200);

  // 製品はロットごとに数える。1 ロットだけ 2 個少なく、残りは帳簿のとおりに数える
  for (const row of await page.getByRole("row").filter({ has: page.getByLabel(/の実棚数$/) }).all()) {
    const book = await row.getByRole("cell").nth(2).innerText();
    await row.getByLabel(/の実棚数$/).fill(book.replace(/[^\d.]/g, ""));
  }
  await page.getByLabel(/^P00012 L\d{4}-\d{4}の実棚数$/).fill(String(before - 2));
  await expect(page.getByRole("row", { name: /P00012/ })).toContainText("-2");
  await page.getByRole("button", { name: "入力を保存" }).click();
  await expect(page.getByText("実棚数を保存しました")).toBeVisible();
  await page.getByRole("button", { name: "承認を申請" }).click();
  await page.getByRole("button", { name: "申請する" }).click();
  await expect(page.getByText(/理由を入力してください: P00012/)).toBeVisible();
  await page.getByRole("button", { name: "キャンセル" }).click();
  await page.getByLabel(/^P00012 L\d{4}-\d{4}の差異の理由$/).fill("出荷の記録もれ");
  await page.getByRole("button", { name: "入力を保存" }).click();
  await expect(page.getByRole("button", { name: "入力を保存" })).toBeDisabled();
  await page.getByRole("button", { name: "承認を申請" }).click();
  await page.getByRole("button", { name: "申請する" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  // 承認されるまで、在庫は変わらない
  expect(await onHand(page, "P00012")).toBe(before);

  // 経営者: ダッシュボードの「承認を待っている申請」から開いて承認する
  await loginAs(page, "management", DEMO_PASSWORD);
  await page.getByRole("region", { name: "承認を待っている申請" }).getByRole("link", { name: /棚卸/ }).click();
  await page.getByRole("link", { name: number }).click();
  await expect(page.getByRole("row", { name: /P00012/ })).toContainText("出荷の記録もれ");
  await page.getByRole("button", { name: "承認", exact: true }).click();
  await page.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByText("確定", { exact: true })).toBeVisible();
  expect(await onHand(page, "P00012")).toBe(before - 2);

  // 上部の検索からも開ける
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").getByRole("combobox").fill(number);
  await page.getByRole("option", { name: new RegExp(number) }).click();
  await expect(page).toHaveURL(url);
});

test("打刻して勤怠を記録し、1か月分を申請して承認を受ける", async ({ page }) => {
  test.slow();
  await loginAs(page, "worker", DEMO_PASSWORD);
  const clock = page.getByRole("region", { name: "打刻" });
  await clock.getByRole("button", { name: "出勤" }).click();
  await expect(clock.getByText("出勤中", { exact: true })).toBeVisible();
  await clock.getByRole("button", { name: "退勤" }).click();
  await expect(clock.getByText("退勤済", { exact: true })).toBeVisible();
  await expect(clock.getByRole("button")).toHaveCount(0);

  // 先月の稼働日をすべて入力する。1 日目は有給休暇にする
  const month = addMonths(businessToday().slice(0, 7), -1);
  await page.goto(`/my-attendance?month=${month}`);
  const missing = page.getByRole("row").filter({ hasText: "未入力" });
  const days = await missing.count();
  expect(days).toBeGreaterThan(15);
  await expect(page.getByRole("button", { name: "承認を申請" })).toHaveCount(0);
  for (let rest = days; rest > 0; rest -= 1) {
    await missing.first().getByRole("button", { name: /を\s*入力$/ }).click();
    if (rest === days) await choose(page, "区分", "有給休暇");
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(missing).toHaveCount(rest - 1);
  }
  const totals = page.getByRole("main").locator("dl").first();
  await expect(totals).toContainText(`出勤${days - 1}日`);
  await expect(totals).toContainText("休暇1日");
  await page.getByRole("button", { name: "承認を申請" }).click();
  await page.getByRole("button", { name: "申請する" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /を\s*修正$/ })).toHaveCount(0);
  // ほかの社員の勤怠は見られない
  expect((await page.goto(`/attendance?month=${month}`))?.status()).toBe(403);

  await loginAs(page, "hr", DEMO_PASSWORD);
  await page.goto(`/attendance?month=${month}&status=PENDING`);
  await page.getByRole("link", { name: "三浦 拓海" }).click();
  await page.getByRole("button", { name: "承認", exact: true }).click();
  await expect(page.getByText("承認済", { exact: true })).toBeVisible();
});
