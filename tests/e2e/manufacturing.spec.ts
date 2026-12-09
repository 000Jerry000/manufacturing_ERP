import { DEMO_PASSWORD } from "../support/test-env";
import { choose, expect, isoDate, loginAs, pick, test } from "./helpers";

test("部品構成: これから適用する版を登録し、必要数を確かめて取り消す", async ({ page }) => {
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto("/boms?q=P00026");
  await page.getByRole("link", { name: "シャフト振れ測定治具" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "シャフト振れ測定治具" })).toBeVisible();
  const url = page.url();
  // 半製品の材料まで、木で表示する
  const tree = page.getByRole("list", { name: "部品構成の木" });
  const steel = tree.getByRole("link", { name: /M00003/ });
  await expect(steel).toBeVisible();
  await tree.locator("summary").filter({ hasText: "軸受ハウジング" }).click({ position: { x: 5, y: 10 } });
  await expect(steel).toBeHidden();

  await page.getByRole("link", { name: "新しい版を登録" }).click();
  await page.getByLabel("適用開始日").fill(isoDate(20));
  await page.getByLabel("変更の理由").fill("ボルトを増やす設計変更");
  await page.getByRole("row").filter({ hasText: "M00032" }).getByLabel(/行目の数量$/).fill("16");
  await page.getByRole("button", { name: "構成を保存" }).click();
  await expect(page.getByText("適用前", { exact: true })).toBeVisible();
  const bolt = page.getByRole("row", { name: /M00032/ });
  await expect(bolt).toContainText("16");

  // 基準日に使う版で計算する
  await page.goto(`${url}?quantity=10`);
  await expect(bolt).toContainText("120");
  await page.getByLabel("製造を始める日").fill(isoDate(20));
  await page.getByLabel("製造数(個)").fill("10");
  await page.getByRole("button", { name: "計算する" }).click();
  await expect(bolt).toContainText("160");

  await page.getByRole("button", { name: "取消" }).click();
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByText("適用前", { exact: true })).toHaveCount(0);
});

test("工程順序: 新しい版を作り、所要日数を計算する", async ({ page }) => {
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto("/routings?q=P00013");
  await page.getByRole("link", { name: "医療機器用クランプ" }).click();
  await page.getByRole("link", { name: "新しい版を登録" }).click();
  await page.getByLabel("変更の理由").fill("段取りの改善");
  await page.getByLabel("2番目の段取り時間").fill("45");
  await page.getByRole("button", { name: "工程を保存" }).click();
  await expect(page.getByText("第2版", { exact: true }).first()).toBeVisible();
  await page.getByLabel("製造数(個)").fill("100");
  await page.getByRole("button", { name: "計算する" }).click();
  // 45 分 + 100 個 × 13 分
  await expect(page.getByRole("row", { name: /マシニング加工/ })).toContainText("1,345分");
});

test("計画の確認から、担当の割り当て、カンバンでの発行、進捗の確認まで", async ({ page }) => {
  test.slow();
  await loginAs(page, "production", DEMO_PASSWORD);
  await page.goto("/production-plans/new");
  await pick(page, "製品", "P00007", /P00007/);
  await page.getByLabel("数量").fill("60");
  await page.getByLabel("完成が必要な日").fill(isoDate(40));
  await choose(page, "担当部署", "製造部");
  await pick(page, "責任者", "E0013", /石塚/);
  await page.getByRole("button", { name: "日程・負荷・部材を確認" }).click();
  const preview = page.getByLabel("計画の確認");
  await expect(preview.getByRole("row", { name: /旋盤加工/ })).toContainText("%");
  await expect(preview.getByRole("row", { name: /M00013/ })).toContainText("8.82 m");
  await page.getByRole("button", { name: "計画を登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^MO/ })).toBeVisible();
  const number = await page.getByRole("heading", { level: 1 }).innerText();
  const orderUrl = page.url();

  await page.getByRole("link", { name: "担当を変更" }).click();
  await pick(page, "旋盤加工の担当者", "E0005", /E0005/);
  await page.getByLabel("旋盤加工の注意点").fill("振れ 0.01 以内");
  await page.getByRole("button", { name: "担当を保存" }).click();
  await expect(page).toHaveURL(orderUrl);
  await expect(page.getByText("振れ 0.01 以内")).toBeVisible();

  // カンバンのカードから発行すると、次の列に移る
  await page.goto("/production-progress/board");
  const card = (column: string) =>
    page.getByRole("region", { name: column, exact: true }).getByRole("listitem").filter({ hasText: number });
  await card("計画").getByRole("button", { name: "発行" }).click();
  await page.getByRole("button", { name: "発行する" }).click();
  await expect(card("指示済")).toBeVisible();
  await expect(card("計画")).toHaveCount(0);
  expect((await page.request.get(`${orderUrl}/pdf`)).headers()["content-type"]).toContain("application/pdf");

  // 担当になった作業者は、自分の分だけに絞り込んで作業を始められる
  await loginAs(page, "worker", DEMO_PASSWORD);
  await page.goto("/processes?assignee=MINE");
  const row = page.getByRole("row", { name: new RegExp(number) });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`${number}-02`);
  await row.getByRole("button", { name: "開始" }).click();
  await choose(page, "作業の種類", "段取り");
  await page.getByRole("button", { name: "開始する" }).click();
  await expect(page.getByRole("region", { name: "作業中" })).toContainText(number);

  await page.goto("/production-progress/board");
  await expect(card("製造中")).toBeVisible();
  await page.goto(`/production-progress/orders?q=${number}`);
  await expect(page.getByRole("row", { name: new RegExp(number) })).toContainText("0 / 60");
  await page.goto("/production-progress");
  await expect(page.getByText("いま作業中")).toBeVisible();
  await page.goto("/production-progress/schedule");
  await expect(page.getByText("予定(上の段)")).toBeVisible();

  // 間違えて始めた作業を取り消す
  await page.goto("/work-logs?status=RUNNING");
  await page.getByRole("row", { name: new RegExp(number) }).getByRole("button", { name: "取消" }).click();
  await page.getByLabel("取消の理由").fill("製造指示の間違い");
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(page.getByRole("region", { name: "作業中" })).toHaveCount(0);
});
