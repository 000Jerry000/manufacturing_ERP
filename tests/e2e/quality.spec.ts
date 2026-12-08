import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, isoDate, loginAs, pick } from "./helpers";

test("得意先から連絡のあった不適合を、原因と対策を記録し、効果を確かめて完了にする", async ({ page }) => {
  test.slow();
  await loginAs(page, "worker", DEMO_PASSWORD);
  await page.goto("/defect-reports/new");
  await choose(page, "見つけた場面", "得意先からの連絡");
  await pick(page, "品目", "P00012", /P00012/);
  await page.getByRole("button", { name: "報告する" }).click();
  await expect(page.getByText(/を入力してください/).first()).toBeVisible();
  await pick(page, "得意先", "C0001", /C0001/);
  await choose(page, "不良の分類", "外観不良");
  await page.getByLabel("数量").fill("3");
  await page.getByLabel("不適合の内容").fill("先端にバリが残っている");
  await page.getByRole("button", { name: "報告する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^NC/ })).toBeVisible();
  const url = page.url();
  const number = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  await expect(page.getByText("調査中", { exact: true }).first()).toBeVisible();

  // 生産管理: 報告の通知から開き、原因と対策を記録する
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto(`/defect-reports?q=${number}`);
  await page.getByRole("link", { name: number }).click();
  await expect(page.getByRole("button", { name: "完了にする" })).toHaveCount(0);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "原因と扱いを記録" }).click();
  await dialog.getByLabel("原因").fill("ブラシが摩耗していた");
  await choose(page, "不適合品の扱い", "手直し");
  await dialog.getByRole("button", { name: "記録する" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "対策を登録" }).click();
  await choose(page, "対策の種類", "是正処置");
  await dialog.getByLabel("対策の内容").fill("ブラシを毎月交換する");
  await choose(page, "担当する人", "三浦 拓海(製造部)");
  await dialog.getByLabel("期限").fill(isoDate(7));
  await dialog.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("row", { name: /ブラシを毎月交換する/ })).toContainText("未実施");
  await expect(page.getByText("対策中", { exact: true })).toBeVisible();

  // 担当者: 実施した内容を記録する。自分が実施した対策の効果は、自分では確認できない
  await loginAs(page, "worker", DEMO_PASSWORD);
  await page.goto("/defect-reports/actions");
  await page.getByRole("link", { name: number }).click();
  const action = page.getByRole("row", { name: /ブラシを毎月交換する/ });
  await action.getByRole("button", { name: "実施を記録" }).click();
  await dialog.getByLabel("実施した内容").fill("交換の予定を点検表に加えた");
  await dialog.getByRole("button", { name: "記録する" }).click();
  await expect(action).toContainText("効果の確認待ち");
  await expect(action.getByRole("button", { name: "効果を確認" })).toHaveCount(0);

  await loginAs(page, "production", DEMO_PASSWORD);
  await page.getByRole("region", { name: "承認を待っている申請" }).getByRole("link", { name: /対策の効果の確認/ }).click();
  await page.getByRole("link", { name: number }).click();
  await action.getByRole("button", { name: "効果を確認" }).click();
  await dialog.getByLabel("確認した結果").fill("次のロットに、バリがなかった");
  await dialog.getByRole("button", { name: "確認済みにする" }).click();
  await expect(action).toContainText("確認済");
  await page.getByRole("button", { name: "完了にする" }).click();
  await dialog.getByRole("button", { name: "完了にする" }).click();
  await expect(page.getByText("完了", { exact: true }).first()).toBeVisible();
  expect((await page.request.get(`${url}/pdf`)).headers()["content-type"]).toContain("application/pdf");
});

test("検査基準を改訂すると、旧版を残して新しい版を使う", async ({ page }) => {
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto("/inspection-standards/new");
  await pick(page, "品目", "M00001", /M00001/);
  // 材料を選ぶと、受入検査だけを登録できる
  await expect(page.getByRole("combobox", { name: "検査の種類" })).toHaveText("受入検査");
  await choose(page, "検査の方法", "抜取検査");
  await page.getByLabel("抜き取る数").fill("3");
  await page.getByLabel("合格とする不良率").fill("0");
  await page.getByLabel("1行目の検査項目").fill("外径");
  await page.getByLabel("1行目の下限").fill("30");
  await page.getByLabel("1行目の上限").fill("29");
  await page.getByLabel("1行目の単位").fill("mm");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("下限以上で入力してください").first()).toBeVisible();
  await page.getByLabel("1行目の下限").fill("28.9");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("受入検査の検査基準 第1版")).toBeVisible();

  await page.getByRole("link", { name: "改訂" }).click();
  await page.getByLabel("1行目の上限").fill("29.1");
  await page.getByLabel("改訂の内容").fill("仕入先の規格に合わせる");
  await page.getByRole("button", { name: "改訂する" }).click();
  await expect(page.getByText("受入検査の検査基準 第2版")).toBeVisible();
  await page.getByRole("link", { name: "第1版" }).click();
  await expect(page.getByText("旧版・使用停止", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "改訂" })).toHaveCount(0);
});

test("時間単価を改定しても、適用を始める日より前の単価は変わらない", async ({ page }) => {
  await loginAs(page, "accounting", DEMO_PASSWORD);
  await page.goto("/costs/rates");
  const row = page.getByRole("row", { name: /^OP010/ });
  const current = await row.getByRole("cell").nth(2).innerText();
  await row.getByRole("button", { name: /改定$/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("適用開始日").fill(isoDate(40));
  await dialog.getByLabel("労務費").fill("3210");
  await dialog.getByRole("button", { name: "登録する" }).click();
  await expect(row).toContainText("3,210円/時");
  expect(await row.getByRole("cell").nth(2).innerText(), "今日の単価は変わらない").toBe(current);
  await page.goto("/costs/rates/history?q=OP010");
  await expect(page.getByRole("row", { name: /3,210/ })).toContainText("適用前");
  await page.goto("/costs/rates");
  await row.getByRole("button", { name: /取消/ }).click();
  await dialog.getByRole("button", { name: "取り消す" }).click();
  await expect(row).not.toContainText("3,210円/時");

  // 作業者は、単価も原価も見られない
  await loginAs(page, "worker", DEMO_PASSWORD);
  expect((await page.goto("/costs/rates"))?.status()).toBe(403);
});
