import { businessToday } from "../../src/lib/format";
import { addMonths } from "../../src/lib/work-calendar";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, expect, loginAs, onHand, test } from "./helpers";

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

test("打刻、休暇の申請、打刻もれの修正から、1か月分の承認まで", async ({ page }) => {
  test.slow();
  // 退勤のあとの時刻では作業を記録できないため、打刻は、ほかのテストで作業を記録しない倉庫の担当で試す
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  const clock = page.getByRole("region", { name: "打刻" });
  await clock.getByRole("button", { name: "出勤" }).click();
  await expect(clock.getByText("出勤中", { exact: true })).toBeVisible();
  await clock.getByRole("button", { name: "休憩開始" }).click();
  await expect(clock.getByText("休憩中", { exact: true })).toBeVisible();
  // 休憩を終えるまで、退勤できない
  await expect(clock.getByRole("button", { name: "退勤" })).toHaveCount(0);
  await clock.getByRole("button", { name: "休憩終了" }).click();
  await clock.getByRole("button", { name: "退勤" }).click();
  await expect(clock.getByText("退勤済", { exact: true })).toBeVisible();
  await expect(clock.getByRole("button")).toHaveCount(0);

  // 来月の初めの休暇を申請する
  await loginAs(page, "worker", DEMO_PASSWORD);
  const [lastMonth, nextMonth] = [-1, 1].map((count) => addMonths(businessToday().slice(0, 7), count));
  await page.goto("/my-attendance");
  await page.getByRole("button", { name: "休暇を申請" }).click();
  const dialog = page.getByRole("dialog");
  await choose(page, "区分", "有給休暇");
  await dialog.getByLabel("開始日").fill(`${nextMonth}-01`);
  await dialog.getByLabel("終了日").fill(`${nextMonth}-12`);
  await dialog.getByLabel("理由").fill("帰省のため");
  await dialog.getByRole("button", { name: "申請する" }).click();
  await expect(dialog).toHaveCount(0);

  // 先月の打刻もれは、本人が理由を付けて修正を申請する
  await page.goto(`/my-attendance?month=${lastMonth}`);
  // 修正の履歴にも「記録なし」の行があるため、日ごとの表の行だけにする
  const missing = page
    .getByRole("row")
    .filter({ hasText: "記録なし" })
    .filter({ has: page.getByRole("button", { name: /修正(を申請)?$/ }) });
  const days = await missing.count();
  expect(days).toBeGreaterThan(15);
  await missing.first().getByRole("button", { name: /修正を申請$/ }).click();
  await dialog.getByRole("button", { name: "申請する" }).click();
  await expect(dialog.getByText("修正の理由を入力してください")).toBeVisible();
  await dialog.getByLabel("修正の理由").fill("打刻を忘れたため");
  await dialog.getByRole("button", { name: "申請する" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("修正の承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "承認を申請" })).toHaveCount(0);
  // ほかの社員の勤怠と休暇は見られない
  for (const path of ["/attendance", "/attendance/corrections", "/leaves", "/schedules"]) {
    expect((await page.goto(path))?.status(), path).toBe(403);
  }

  // 人事: 休暇と修正を承認し、残りの日は勤怠を管理する画面で直接直す
  await loginAs(page, "hr", DEMO_PASSWORD);
  await page.getByRole("region", { name: "承認を待っている申請" }).getByRole("link", { name: /^休暇/ }).click();
  await page.getByRole("row", { name: /三浦 拓海/ }).getByRole("button", { name: "承認" }).click();
  await expect(page.getByText("条件に一致する休暇の申請はありません")).toBeVisible();
  await page.goto("/leaves");
  await expect(page.getByRole("row", { name: /三浦 拓海/ })).toContainText("承認済");
  await page.goto(`/schedules?month=${nextMonth}`);
  await expect(page.getByRole("row", { name: /三浦 拓海/ }).getByText("有", { exact: true }).first()).toBeVisible();
  await page.goto("/attendance/corrections");
  await page.getByRole("row", { name: /三浦 拓海/ }).getByRole("button", { name: "承認" }).first().click();
  await expect(page.getByRole("row", { name: /三浦 拓海.*修正済.*打刻を忘れたため/ })).toBeVisible();

  await page.goto(`/attendance?month=${lastMonth}&q=E0005`);
  await page.getByRole("link", { name: "三浦 拓海" }).click();
  const notice = page.getByText(/出勤か退勤の記録がない日が\d+日あります/);
  await expect(notice).toContainText(`${days - 1}日`);
  for (let rest = days - 1; rest > 0; rest -= 1) {
    await missing.first().getByRole("button", { name: /修正$/ }).click();
    await dialog.getByLabel("修正の理由").fill("タイムカードの故障");
    // 最初の日だけ、45 分の残業にする
    if (rest === days - 1) await dialog.getByLabel("退勤").fill("18:15");
    await dialog.getByRole("button", { name: "修正する" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(missing).toHaveCount(rest - 1);
  }
  const totals = page.getByRole("main").locator("dl").first();
  await expect(totals).toContainText(`出勤${days}日`);
  await expect(totals).toContainText("残業0:45");
  await expect(notice).toHaveCount(0);

  await loginAs(page, "worker", DEMO_PASSWORD);
  await page.goto(`/my-attendance?month=${lastMonth}`);
  await page.getByRole("button", { name: "承認を申請" }).click();
  await page.getByRole("button", { name: "申請する" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /修正を申請$/ })).toHaveCount(0);

  await loginAs(page, "hr", DEMO_PASSWORD);
  await page.goto(`/attendance?month=${lastMonth}&status=PENDING`);
  await page.getByRole("link", { name: "三浦 拓海" }).click();
  await page.getByRole("button", { name: "承認", exact: true }).click();
  await expect(page.getByText("承認済", { exact: true })).toBeVisible();
});
