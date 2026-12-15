import type { Page } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { choose, expect, isoDate, loginAs, openFromMenu, test } from "./helpers";

/**
 * 仕事の流れの順のメニューで、工程ごとの見積から、指示書、外注、工数の入力、売上、集計まで。
 * 承認、生産計画、最終検査、出荷、在庫を省く設定に変えて行い、終わったら元に戻す。
 */

const SWITCHES = ["見積の承認", "発注の承認", "受注の製造と在庫の連動", "完成のときの最終検査", "作業時間と勤怠の照合"];

async function setFlow(page: Page, isSimple: boolean) {
  await loginAs(page, "admin", DEMO_PASSWORD);
  await page.goto("/settings/system");
  await page.getByRole("switch", { name: "仕事の流れの順のメニュー" }).setChecked(isSimple);
  for (const name of SWITCHES) await page.getByRole("switch", { name }).setChecked(!isSimple);
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("業務の基準を変更しました").first()).toBeVisible();
}

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await setFlow(page, false);
  await expect(page.getByRole("navigation", { name: "メインメニュー" }).getByRole("button", { name: "生産管理" })).toBeVisible();
  await page.close();
});

const step = (page: Page, number: number) => page.getByRole("listitem", { name: `1行目の工程${number}`, exact: true });

/** 「1行目の工程1の区分」などの欄と取り違えないよう、名前の全体が同じ欄を選ぶ */
async function chooseProcess(page: Page, number: number, process: string) {
  await page.getByRole("combobox", { name: `1行目の工程${number}`, exact: true }).click();
  await page.getByRole("option", { name: process, exact: true }).click();
}

const heading = (page: Page, name: RegExp) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

/** 0:00 から順に、終わった作業を入力する */
async function recordWork(page: Page, process: string, type: string, [from, to]: [string, string], good?: string) {
  const table = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "時間(実績/予定)" }) });
  await table.getByRole("row", { name: new RegExp(`${process}\\s*MO`) }).getByRole("link", { name: "実績入力" }).click();
  await choose(page, "作業の種類", type);
  await page.getByLabel("開始時刻").fill(from);
  await page.getByLabel("終了時刻").fill(to);
  await page.getByLabel("休憩時間").fill("0");
  if (good) {
    await page.getByLabel("良品数").fill(good);
    await choose(page, "この工程", "これで完了にする");
  }
  await page.getByRole("button", { name: "実績を登録" }).click();
  await heading(page, /^MO/);
}

test("見積の工程が、外注の分も指示書になり、工数を入力すると、売上と、受注ごとの利益まで進む", async ({ page }) => {
  test.slow();
  const now = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", timeStyle: "short" }).format(new Date());
  test.skip(now < "00:15", "先の時刻の作業は入力できないため、0:15 を過ぎてから実行してください");
  await setFlow(page, true);

  // ホームとメニューに、得意先の業務フローと同じ段階が並ぶ
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "メインメニュー" });
  await expect(menu.getByRole("button")).toContainText(["見積・受注", "① 社内加工", "② 外注加工・発注", "売上・請求・入金", "③ 集計"]);
  await expect(page.getByRole("link", { name: /売上待ちの受注/ })).toBeVisible();

  // 営業: 旋盤(段取り 30 分 + 6 分 × 10)× 7,500 円、表面処理 300 円 × 10、検査 3 分 × 10 × 4,200 円、材料 1,200 円 × 10
  await loginAs(page, "sales", DEMO_PASSWORD);
  await openFromMenu(page, "見積・受注", "見積");
  await page.getByRole("link", { name: "見積を作成" }).first().click();
  await page.getByRole("combobox", { name: "得意先" }).click();
  await page.getByPlaceholder("コードや名称で検索").fill("C0005");
  await page.getByRole("option").first().click();
  await page.getByLabel("件名").fill("試作ブラケットの加工");
  await page.getByLabel("1行目の品名").fill("試作ブラケット");
  await page.getByLabel("1行目の数量").fill("10");
  const addStep = page.getByRole("button", { name: "工程を追加" });
  while ((await page.getByRole("listitem", { name: /^1行目の工程\d$/ }).count()) < 3) await addStep.click();
  await chooseProcess(page, 1, "旋盤加工");
  await page.getByLabel("1行目の工程1の段取り時間").fill("30");
  await page.getByLabel("1行目の工程1の加工時間").fill("6");
  await page.getByLabel("1行目の工程1の時間単価").fill("7500");
  // 外注する工程を選ぶと、外注先も入る
  await chooseProcess(page, 2, "表面処理");
  await expect(step(page, 2)).toContainText("ギンセツ");
  await page.getByLabel("1行目の工程2の外注単価").fill("300");
  await page.getByLabel("1行目の工程2の外注日数").fill("4");
  await chooseProcess(page, 3, "検査");
  await page.getByLabel("1行目の工程3の加工時間").fill("3");
  await page.getByLabel("1行目の工程3の時間単価").fill("4200");
  await page.getByLabel("1行目の材料費").fill("1200");
  await page.getByLabel("1行目の管理費と利益").fill("20");
  await expect(page.getByLabel("1行目の単価")).toHaveValue(/3,?402/);
  await page.getByRole("button", { name: "登録する" }).click();
  await heading(page, /^Q/);
  await expect(page.getByRole("row", { name: /社内加工費/ })).toContainText("13,350円");
  await page.getByRole("button", { name: "見積を確定" }).click();
  await expect(page.getByRole("link", { name: "見積書(内訳つき)" })).toBeVisible();
  expect((await page.request.get(`${page.url()}/pdf?breakdown=1`)).status()).toBe(200);

  await page.getByRole("link", { name: "受注を登録" }).click();
  await page.getByLabel("1行目の納期").fill(isoDate(30));
  await page.getByRole("button", { name: "登録する" }).click();
  await heading(page, /^SO/);
  const orderNumber = await page.getByRole("heading", { level: 1 }).innerText();
  const orderUrl = page.url();
  await page.getByRole("button", { name: "受注を確定" }).click();
  await expect(page.getByText("社内+外注")).toBeVisible();

  // 生産管理: 見積の工程がそのまま入った指示書を、確かめて発行する
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto(orderUrl);
  await page.getByRole("link", { name: "指示書を作成" }).click();
  await expect(page.getByText(/^見積 Q.* で計算した工程を写しています/)).toBeVisible();
  await expect(page.getByLabel("工程2の外注単価")).toHaveValue("300");
  await page.getByRole("button", { name: "指示書を発行する" }).click();
  await heading(page, /^MO/);
  const instructionUrl = page.url();
  await expect(page.getByText("指示済", { exact: true })).toBeVisible();
  expect((await page.request.get(`${instructionUrl}/pdf`)).status()).toBe(200);
  await recordWork(page, "旋盤加工", "段取り", ["00:00", "00:05"]);
  await recordWork(page, "旋盤加工", "加工", ["00:05", "00:10"], "10");

  // 購買: 外注の工程から加工依頼書を作る。承認は要らない
  await loginAs(page, "purchasing", DEMO_PASSWORD);
  await openFromMenu(page, "② 外注加工・発注", "外注の手配");
  await page.getByRole("row", { name: /試作ブラケット/ }).getByRole("button", { name: "発注を作成" }).click();
  await heading(page, /^PO/);
  const purchaseUrl = page.url();
  await page.getByRole("button", { name: "発注を確定" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "確定する" }).click();
  await expect(page.getByText("発注済", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "加工依頼書" })).toBeVisible();
  expect((await page.request.get(`${purchaseUrl}/pdf`)).status()).toBe(200);

  await loginAs(page, "warehouse", DEMO_PASSWORD);
  await page.goto(purchaseUrl);
  await page.getByRole("link", { name: "入荷を登録" }).click();
  await page.getByLabel(/の納品数$/).fill("10");
  await page.getByRole("button", { name: "入荷を登録" }).click();
  await heading(page, /^GR/);

  // 最後の工程が終わると、最終検査も在庫への入庫もなしに、完成になる
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto(instructionUrl);
  await recordWork(page, "検査", "検査", ["00:10", "00:15"], "10");
  await expect(page.getByText("完成", { exact: true }).first()).toBeVisible();

  // 倉庫: 出荷を登録せずに、完成したものを売上にする
  await loginAs(page, "warehouse", DEMO_PASSWORD);
  await page.goto(orderUrl);
  await page.getByRole("button", { name: "売上を計上" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "計上する" }).click();
  const flow = page.getByRole("region", { name: "見積から入金までの流れ" });
  await expect(flow.getByRole("listitem").filter({ hasText: "製造" })).toContainText("完成");
  await expect(flow.getByRole("listitem").filter({ hasText: "出荷" })).toHaveCount(0);
  await expect(page.getByText("売上計上済", { exact: true }).first()).toBeVisible();

  // 経営: ③ 集計で、段取り、加工、検査の時間と、受注の利益を確かめる。外注費は、支払予定にも入る
  await loginAs(page, "management", DEMO_PASSWORD);
  await openFromMenu(page, "③ 集計", "工数と原価の集計");
  await page.getByLabel(/^受注番号/).fill(orderNumber);
  await page.getByRole("button", { name: "集計", exact: true }).click();
  const order = page.getByRole("row", { name: new RegExp(orderNumber) });
  await expect(order).toContainText("34,020円");
  await expect(order).toContainText("3,000円");
  await expect(page.getByRole("figure", { name: "担当者別の段取り・加工・検査の時間" })).toBeVisible();
  expect((await page.request.get(`/summary/export?table=orders&format=pdf&q=${orderNumber}`)).status()).toBe(200);
});
