import { type Page, expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, isoDate, loginAs, pick } from "./helpers";

const operationRow = (page: Page, name: string) =>
  page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "時間(実績/予定)" }) }).getByRole("row", { name });

/** 在庫照会の CSV から、手持ちの在庫数を読み取る */
async function onHand(page: Page, code: string): Promise<number> {
  const csv = await (await page.request.get(`/inventory/export?q=${code}`)).text();
  const [header, row] = csv.split(/\r?\n/).map((line) => line.replaceAll('"', "").split(","));
  expect(row).toContain(code);
  return Number(row![header!.indexOf("手持ち")]);
}

test("部材の出庫から作業、最終検査を経て、完成品の入庫と原価まで", async ({ page }) => {
  test.slow();
  await loginAs(page, "production", DEMO_PASSWORD);
  const materialBefore = await onHand(page, "M00024");
  const productBefore = await onHand(page, "P00006");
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

  // 作業者: 必要数(20 個 × 0.042m × 1.05 = 0.882m)を出庫する
  await loginAs(page, "worker", DEMO_PASSWORD);
  await page.goto(orderUrl);
  await page.getByRole("link", { name: "部材の出庫・戻し" }).click();
  await expect(page.getByLabel(/の出庫数$/)).toHaveValue("0.882");
  await page.getByRole("button", { name: "出庫を登録" }).click();
  await expect(page.getByRole("row", { name: /M00024/ })).toContainText(/0\.882\s*m.*0\.882\s*m/);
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
  await choose(page, "不良の種類", "寸法不良");
  await dialog.getByRole("button", { name: "終了して登録" }).click();
  await expect(current).toHaveCount(0);
  await expect(operationRow(page, "旋盤加工")).toContainText("完了");

  // あとから実績を入力する。前の工程の良品数を超える入力は受け付けない
  await operationRow(page, "仕上げ・洗浄").getByRole("link", { name: "実績入力" }).click();
  await page.getByLabel("作業時間").fill("60");
  await page.getByLabel("良品数").fill("20");
  await choose(page, "この工程", "これで完了にする");
  await page.getByRole("button", { name: "実績を登録" }).click();
  await expect(page.getByText(/前の工程「旋盤加工」の良品数\(19個\)を超えます/).first()).toBeVisible();
  await page.getByLabel("良品数").fill("19");
  await page.getByRole("button", { name: "実績を登録" }).click();
  await expect(page).toHaveURL(orderUrl);
  await expect(page.getByText("検査待ち", { exact: true })).toBeVisible();

  // 最終検査: 規格から外れた測定値は自動で不合格になる
  await page.getByRole("link", { name: "最終検査を登録" }).click();
  await expect(page.getByLabel("検査数")).toHaveValue("19");
  await page.getByRole("button", { name: "検査項目を追加" }).click();
  await page.getByLabel("2行目の検査項目").fill("外径 φ12");
  await page.getByLabel("2行目の下限").fill("11.98");
  await page.getByLabel("2行目の上限").fill("12.02");
  await page.getByLabel("2行目の測定値").fill("12.05");
  const measurement = page.getByRole("row").filter({ has: page.getByLabel("2行目の測定値") });
  await expect(measurement).toContainText("不合格");
  await page.getByLabel("2行目の測定値").fill("12.01");
  await expect(measurement).not.toContainText("不合格");
  await page.getByRole("button", { name: "不合格を追加" }).click();
  await page.getByLabel("1行目の不合格数").fill("1");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^QC/ })).toBeVisible();
  const inspectionUrl = page.url();
  expect((await page.request.get(`${inspectionUrl}/pdf`)).status()).not.toBe(200);
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "承認", exact: true })).toHaveCount(0);

  // 生産管理: 承認すると完成品が入庫され、原価が確定する
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto(inspectionUrl);
  await page.getByRole("button", { name: "承認", exact: true }).click();
  await page.getByRole("button", { name: "承認する" }).click();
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
  await expect(page.getByRole("row", { name: /仕上げ・洗浄/ })).toContainText("60分");
});
