import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, isoDate, loginAs, onHand, pick } from "./helpers";

test("購買依頼を承認して発注し、分けて入荷したあと、不良を返品するまで", async ({ page }) => {
  test.slow();

  // 倉庫: 在庫として管理する材料と、品名を直接入力する工具を、まとめて依頼する
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  const before = await onHand(page, "M00038");
  await page.goto("/purchase-requests/new");
  await page.getByLabel("使い道・理由").fill("切削油の補充と保護具");
  await pick(page, "1行目の材料", "M00038", /M00038/);
  await page.getByLabel("1行目の数量").fill("36");
  await page.getByLabel("1行目の希望納期").fill(isoDate(14));
  await page.getByRole("button", { name: "明細を追加" }).click();
  await page.getByLabel("2行目の品名").fill("保護めがね");
  await page.getByLabel("2行目の数量").fill("10");
  await page.getByLabel("2行目の希望納期").fill(isoDate(14));
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^PR/ })).toBeVisible();
  const requestNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const requestUrl = page.url();
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "承認する" })).toHaveCount(0);

  // 購買: 理由を付けて差し戻し、直した依頼を承認する
  await loginAs(page, "purchasing", DEMO_PASSWORD);
  await page.goto(requestUrl);
  await page.getByRole("button", { name: "差し戻す" }).click();
  await page.getByRole("dialog").getByLabel("差し戻しの理由").fill("保護めがねは5個で足りるはずです");
  await page.getByRole("dialog").getByRole("button", { name: "差し戻す" }).click();
  await expect(page.getByText("作成中", { exact: true })).toBeVisible();

  await loginAs(page, "warehouse", DEMO_PASSWORD);
  await page.goto(`${requestUrl}/edit`);
  await page.getByLabel("2行目の数量").fill("5");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByRole("row", { name: /保護めがね/ })).toContainText(/5\s*個/);
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();

  await loginAs(page, "purchasing", DEMO_PASSWORD);
  await page.goto(requestUrl);
  await page.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByText("発注待ち", { exact: true })).toBeVisible();

  // 希望の仕入先がない明細は、発注する仕入先を選ぶまで発注にできない
  await page.getByRole("link", { name: "発注する" }).click();
  await page.getByLabel("すべての明細を選択").check();
  await page.getByRole("button", { name: /^選択した2件を発注にする/ }).click();
  await expect(page.getByText(/保護めがね: 発注する仕入先を選択してください/)).toBeVisible();
  await pick(page, `${requestNumber} 保護めがねの仕入先`, "S0010", /S0010/);
  await page.getByRole("button", { name: /^選択した2件を発注にする\(1社\)/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^PO/ })).toBeVisible();
  const orderNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const orderUrl = page.url();
  await expect(page.getByRole("link", { name: new RegExp(requestNumber) })).toHaveCount(2);
  await page.goto(`${orderUrl}/edit`);
  await page.getByLabel("2行目の単価").fill("900");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await page.getByRole("button", { name: "承認を申請" }).click();
  await expect(page.getByText("承認待ち", { exact: true })).toBeVisible();
  await page.goto(requestUrl);
  await expect(page.getByText("発注済", { exact: true }).first()).toBeVisible();

  await loginAs(page, "management", DEMO_PASSWORD);
  await page.goto(orderUrl);
  await page.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByText("発注済", { exact: true })).toBeVisible();
  expect((await page.request.get(`${orderUrl}/pdf`)).headers()["content-type"]).toContain("application/pdf");

  // 倉庫: 1回目は切削油の半分だけが届く
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  const receive = async (oil: string, glasses: string) => {
    await page.goto(`/goods-receipts/expected?q=${orderNumber}`);
    await page.getByRole("link", { name: "入荷を登録" }).first().click();
    await page.getByLabel(/切削油.*の納品数$/).fill(oil);
    const other = page.getByLabel(/保護めがね.*の納品数$/);
    if ((await other.count()) > 0) await other.fill(glasses);
    await page.getByRole("button", { name: "入荷を登録" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^GR/ })).toBeVisible();
  };
  await receive("18", "0");
  await page.goto("/purchase-orders?status=PARTIAL");
  await expect(page.getByRole("row", { name: new RegExp(orderNumber) })).toContainText("一部入荷");
  expect(await onHand(page, "M00038")).toBe(before + 18);

  // 2回目に残りが届く。品名を直接入力した明細は、在庫の数を変えない
  await receive("18", "5");
  const receiptUrl = page.url();
  await page.goto(orderUrl);
  await expect(page.getByText("入荷完了", { exact: true })).toBeVisible();
  expect(await onHand(page, "M00038")).toBe(before + 36);

  // 受け入れたあとの不良を返し、代わりを受け取る。返した分は発注残に戻る
  await page.goto(receiptUrl);
  await page.getByRole("link", { name: "返品を登録" }).click();
  await page.getByLabel("返品の理由").fill("缶がへこみ、油が漏れている");
  await choose(page, "返品後の扱い", "代替品を受け取る");
  await page.getByLabel(/切削油.*の返品数$/).fill("19");
  await page.getByRole("button", { name: "返品を登録" }).click();
  await expect(page.getByText(/返品できる数/).last()).toBeVisible();
  await expect(page).toHaveURL(/returns\/new/);
  await page.getByLabel(/切削油.*の返品数$/).fill("18");
  await page.getByRole("button", { name: "返品を登録" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^RT/ })).toBeVisible();
  const returnNumber = await page.getByRole("heading", { level: 1 }).innerText();
  expect(await onHand(page, "M00038")).toBe(before + 18);
  await page.goto(orderUrl);
  await expect(page.getByText("一部入荷", { exact: true })).toBeVisible();
  await page.goto(`/goods-receipts/expected?q=${orderNumber}`);
  await expect(page.getByRole("row", { name: /水溶性切削油/ })).toContainText(/18\s*L/);

  // 代わりの品が届くと、発注は完了に戻る
  await receive("18", "0");
  expect(await onHand(page, "M00038")).toBe(before + 36);
  await page.goto("/inventory/movements?q=M00038");
  await expect(page.getByRole("row", { name: new RegExp(`仕入先へ返品.*-18.*${returnNumber}`) })).toBeVisible();

  // 購買: 履歴と評価に表れる
  await loginAs(page, "purchasing", DEMO_PASSWORD);
  await page.goto(`/purchase-history?q=${orderNumber}`);
  await expect(page.getByRole("row", { name: new RegExp(returnNumber) })).toContainText(/-18/);
  await page.goto("/supplier-performance?q=S0010");
  await expect(page.getByRole("row", { name: /S0010/ })).toContainText("評価");
});

test("製品をロットごとに移し、置き場を決めて、在庫の概況で確かめる", async ({ page }) => {
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  const before = await onHand(page, "P00010");

  // 第二倉庫に棚番を作る。同じ倉庫に同じ棚番は登録できない
  await page.goto("/inventory/warehouses");
  await page.getByRole("link", { name: "第二倉庫" }).click();
  const dialog = page.getByRole("dialog");
  const addLocation = async (code: string) => {
    await page.getByRole("button", { name: "棚番を登録" }).click();
    await dialog.getByLabel("棚番").fill(code);
    await dialog.getByLabel("説明").fill("出荷前の仮置き");
    await dialog.getByRole("button", { name: "登録" }).click();
  };
  await addLocation("Z-01");
  await expect(page.getByRole("row", { name: /Z-01/ })).toBeVisible();
  await addLocation("Z-01");
  await expect(dialog.getByRole("alert")).toHaveText("この棚番は、同じ倉庫で既に使われています。");
  await page.keyboard.press("Escape");

  // ロットを選んで移す。合計は変わらず、倉庫の内訳だけが変わる
  await page.goto("/inventory?q=P00010");
  await page.getByRole("link", { name: "P00010" }).click();
  await page.getByRole("button", { name: "倉庫間の移動" }).click();
  await choose(page, "移動先の倉庫", "第二倉庫");
  await dialog.getByLabel("数量").fill("10");
  await dialog.getByLabel("理由").fill("置き場の調整");
  await dialog.getByRole("button", { name: "移動を登録" }).click();
  await expect(page.getByRole("row", { name: /^第二倉庫 未設定/ })).toContainText(/10\s*個/);
  expect(await onHand(page, "P00010")).toBe(before);

  await page.getByRole("row", { name: /^第二倉庫 未設定/ }).getByRole("button", { name: "変更" }).click();
  await choose(page, "棚番", "Z-01 出荷前の仮置き");
  await dialog.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByRole("row", { name: /^第二倉庫 Z-01/ })).toBeVisible();

  // ロットの画面に、倉庫ごとの在庫と入出庫が表れる
  await page.goto("/inventory/products?q=P00010");
  await page.getByRole("link", { name: /^L\d{4}-\d{4}$/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: /^L\d{4}-\d{4}$/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /^第二倉庫/ })).toContainText(/10\s*個/);
  await expect(page.getByRole("row", { name: /倉庫間移動/ })).toHaveCount(2);

  await page.goto("/stock-overview");
  await expect(page.getByText(/P00010/).first()).toBeVisible();
  // 倉庫の担当者には、在庫の金額を見せない
  await expect(page.getByText("在庫金額")).toHaveCount(0);
});
