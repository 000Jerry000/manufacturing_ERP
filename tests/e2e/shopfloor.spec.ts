import { type Page, expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, isoDate, loginAs, onHand, pick } from "./helpers";

const operationRow = (page: Page, name: string) =>
  page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "時間(実績/予定)" }) }).getByRole("row", { name });

test("部材の出庫から作業、最終検査を経て、完成の登録と原価まで", async ({ page }) => {
  test.slow();
  // 製造指示を発行した日の、0:00〜0:10 の作業をあとから入力する
  const now = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", timeStyle: "short" }).format(new Date());
  test.skip(now < "00:10", "先の時刻の作業は入力できないため、0:10 を過ぎてから実行してください");
  await loginAs(page, "production", DEMO_PASSWORD);
  const materialBefore = await onHand(page, "M00024");
  const productBefore = await onHand(page, "P00006");
  // 最終検査の項目と合格の基準を決めておく
  await page.goto("/inspection-standards/new");
  await pick(page, "品目", "P00006", /P00006/);
  await choose(page, "検査の種類", "最終検査");
  await page.getByLabel("合格とする不良率").fill("0");
  await page.getByLabel("1行目の検査項目").fill("外径 φ12");
  await page.getByLabel("1行目の下限").fill("11.98");
  await page.getByLabel("1行目の上限").fill("12.02");
  await page.getByLabel("1行目の単位").fill("mm");
  await page.getByRole("button", { name: "検査項目を追加" }).click();
  await page.getByLabel("2行目の検査項目").fill("外観");
  await page.getByLabel("2行目の合格の基準").fill("きずと打痕がない");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("最終検査の検査基準 第1版")).toBeVisible();

  await page.goto("/production-plans/new");
  await pick(page, "製品", "P00006", /P00006/);
  await page.getByLabel("数量").fill("20");
  await page.getByLabel("完成が必要な日").fill(isoDate(30));
  await page.getByRole("button", { name: "計画を登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^MO/ })).toBeVisible();
  const number = await page.getByRole("heading", { level: 1 }).innerText();
  const orderUrl = page.url();
  await page.getByRole("button", { name: "製造指示を発行" }).click();
  await page.getByRole("button", { name: "発行する" }).click();
  await expect(page.getByText("指示済", { exact: true })).toBeVisible();

  // 作業者: 必要数(20 個 × 0.042m × 1.05 = 0.882m)のうち、0.5m を先に出庫する
  await loginAs(page, "worker", DEMO_PASSWORD);
  await page.goto(orderUrl);
  await page.getByRole("link", { name: "部材の出庫・戻し" }).click();
  await expect(page.getByLabel(/の出庫数$/)).toHaveValue("0.882");
  await page.getByLabel(/の出庫数$/).fill("0.5");
  await page.getByRole("button", { name: "出庫を登録" }).click();
  await expect(page.getByRole("row", { name: /M00024/ })).toContainText(/0\.882\s*m.*0\.5\s*m/);
  await expect(page.getByText("製造中", { exact: true })).toBeVisible();

  // 時間を計って作業する。良品と不良の合計が製造数に届くまで、工程は完了できない
  await operationRow(page, "旋盤加工").getByRole("button", { name: "開始" }).click();
  await page.getByRole("button", { name: "開始する" }).click();
  const current = page.getByRole("region", { name: "作業中" });
  await expect(current).toContainText(number);
  await expect(page.getByRole("button", { name: "開始" })).toHaveCount(0);
  await current.getByRole("button", { name: "終了" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("良品数").fill("19");
  await choose(page, "この工程", "これで完了にする");
  await dialog.getByRole("button", { name: "終了して登録" }).click();
  await expect(page.getByText(/良品にも不良にもなっていない分が1個あります/)).toBeVisible();
  await dialog.getByLabel("不良数").fill("1");
  await choose(page, "不良の分類", "寸法不良");
  await dialog.getByRole("button", { name: "終了して登録" }).click();
  await expect(current).toHaveCount(0);
  await expect(operationRow(page, "旋盤加工")).toContainText("完了");

  // あとから実績を入力する。計って作業した時間とは重ねられず、前の工程の良品数も超えられない
  await operationRow(page, "仕上げ・洗浄").getByRole("link", { name: "実績入力" }).click();
  await page.getByLabel("開始時刻").fill("00:00");
  await page.getByLabel("終了時刻").fill("00:10");
  await page.getByLabel("休憩時間").fill("10");
  await page.getByRole("button", { name: "実績を登録" }).click();
  await expect(page.getByText("開始から終了までの時間(10分)より短くしてください")).toBeVisible();
  await page.getByLabel("休憩時間").fill("0");
  await page.getByLabel("良品数").fill("20");
  await choose(page, "この工程", "これで完了にする");
  await page.getByRole("button", { name: "実績を登録" }).click();
  await expect(page.getByText(/前の工程「旋盤加工」の良品数\(19個\)を超えます/).first()).toBeVisible();
  await page.getByLabel("良品数").fill("19");
  await page.getByRole("button", { name: "実績を登録" }).click();
  await expect(page).toHaveURL(orderUrl);
  await expect(page.getByText("検査待ち", { exact: true })).toBeVisible();

  // 休憩を引き忘れたことに気付いて、訂正する。変更の前後と理由が履歴に残る
  await page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "作業日" }) })
    .getByRole("row", { name: /仕上げ・洗浄/ }).getByRole("link").first().click();
  await page.getByRole("link", { name: "訂正" }).click();
  await page.getByLabel("休憩時間").fill("4");
  await page.getByRole("button", { name: "訂正を保存" }).click();
  await expect(page.getByText("訂正の理由を入力してください")).toBeVisible();
  await page.getByLabel("理由").fill("休憩を引いていなかったため");
  await page.getByRole("button", { name: "訂正を保存" }).click();
  await expect(page.getByText("6分", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "変更内容" }).first().click();
  await expect(page.getByRole("dialog")).toContainText("休憩を引いていなかったため");
  await page.goto(orderUrl);

  // 最終検査: 検査基準の項目を測る。規格から外れた測定値は自動で不合格になる
  await page.getByRole("link", { name: "最終検査を登録" }).click();
  await expect(page.getByLabel("検査数")).toHaveValue("19");
  await expect(page.getByText("検査基準の第1版の項目です")).toBeVisible();
  await page.getByLabel("1行目の測定値").fill("12.05");
  const measurement = page.getByRole("row").filter({ has: page.getByLabel("1行目の測定値") });
  await expect(measurement).toContainText("不合格");
  await page.getByLabel("1行目の測定値").fill("12.01");
  await expect(measurement).not.toContainText("不合格");
  await page.getByRole("button", { name: "不合格を追加" }).click();
  await choose(page, "1行目の不良の分類", "外観不良");
  await page.getByLabel("1行目の不合格数").fill("1");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^QC/ })).toBeVisible();
  const inspectionUrl = page.url();
  // 不合格が 1 個でもあれば、検査の判定も不合格になる。そのまま不適合を報告できる
  await expect(page.getByRole("definition").filter({ hasText: /^不合格$/ })).toBeVisible();
  await page.getByRole("link", { name: "不適合を報告" }).click();
  await expect(page.getByLabel("数量")).toHaveValue("1");
  await page.getByLabel("不適合の内容").fill("外周に深さ0.1mmのきずがある");
  await page.getByRole("button", { name: "報告する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^NC/ })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(number);
  await page.goto(inspectionUrl);
  expect((await page.request.get(`${inspectionUrl}/pdf`)).status()).not.toBe(200);
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "完成を登録" })).toHaveCount(0);

  // 生産管理: 残りの部材の消費と一緒に完成を登録する。在庫が足りなければ、何も反映しない
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto(`/production-completions?q=${number}`);
  await page.getByRole("link", { name: "完成を登録" }).click();
  await expect(page.getByText("完成数(最終検査の合格)")).toBeVisible();
  await expect(page.getByLabel(/の消費数$/)).toHaveValue("0.382");
  await page.getByLabel(/の消費数$/).fill("99999");
  await page.getByRole("button", { name: "完成を登録" }).click();
  await expect(page.getByText(/在庫が不足しています/).first()).toBeVisible();
  expect(await onHand(page, "P00006")).toBe(productBefore);
  await page.getByLabel(/の消費数$/).fill("0.382");
  await page.getByRole("button", { name: "完成を登録" }).click();
  await expect(page).toHaveURL(orderUrl);
  await page.goto(inspectionUrl);
  await expect(page.getByText("承認済", { exact: true })).toBeVisible();
  expect((await page.request.get(`${inspectionUrl}/pdf`)).status()).toBe(200);
  expect(await onHand(page, "M00024")).toBeCloseTo(materialBefore - 0.882, 3);
  expect(await onHand(page, "P00006")).toBe(productBefore + 18);

  await page.goto(orderUrl);
  await expect(page.getByText("完成", { exact: true }).first()).toBeVisible();
  await page.goto(`/costs?q=${number}`);
  await page.getByRole("link", { name: number }).click();
  // 材料費は 0.882m × 1,150 円
  await expect(page.getByRole("row", { name: /^材料費/ })).toContainText("1,014円");
  await expect(page.getByRole("row", { name: /仕上げ・洗浄/ })).toContainText("6分");
});
