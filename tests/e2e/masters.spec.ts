import { type Page, expect, test } from "@playwright/test";
import { DEMO_PASSWORD } from "../support/test-env";
import { login } from "./helpers";

/** 検索して選ぶ入力欄から 1 件を選ぶ */
async function pick(page: Page, label: string, query: string, option: RegExp) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByPlaceholder("コードや名称で検索").fill(query);
  await page.getByRole("option", { name: option }).click();
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("得意先: 登録、編集、取引停止、削除", async ({ page }) => {
  await login(page, "sales@arctech.example", DEMO_PASSWORD);
  await page.goto("/customers");
  await page.getByRole("link", { name: "得意先を登録" }).click();

  // 入力の誤りは、その項目に表示する
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("得意先名を入力してください")).toBeVisible();
  await page.getByLabel("得意先名").fill("株式会社ソラネ計装");
  await page.getByLabel("フリガナ").fill("ソラネケイソウ");
  await page.getByLabel("郵便番号").fill("000-9001");
  await page.getByLabel("住所").fill("東京都架空区空音 1-1");
  await page.getByLabel("電話番号").fill("03-0000-9001");
  await pick(page, "営業担当(自社)", "みやした", /宮下 彩花/);
  await choose(page, "締日", "20日");
  await choose(page, "支払月", "当月");
  await choose(page, "支払日", "10日");
  await page.getByLabel("与信限度額").fill("3,000,000");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("当月払いの場合は、締日より後の日を選択してください")).toBeVisible();
  await choose(page, "支払日", "末日");
  await page.getByRole("button", { name: "登録する" }).click();

  // 全角で入力した値も半角にそろい、担当者と取引条件が保存される
  await expect(page.getByRole("heading", { level: 1, name: "株式会社ソラネ計装" })).toBeVisible();
  await expect(page.getByText(/^C\d{4}$/)).toBeVisible();
  await expect(page.getByText("20日締め 当月末日払い")).toBeVisible();
  await expect(page.getByText("3,000,000円")).toBeVisible();
  await expect(page.getByText("宮下 彩花").last()).toBeVisible();

  await page.getByRole("link", { name: "編集" }).click();
  await expect(page.getByLabel("得意先コード")).toBeDisabled();
  await page.getByLabel("先方担当者").fill("空音 光");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("空音 光")).toBeVisible();

  // 停止すると通常の一覧から外れ、条件を変えれば見つかる
  await page.getByRole("button", { name: "取引停止" }).click();
  await page.getByRole("button", { name: "取引停止にする" }).click();
  await expect(page.getByRole("button", { name: "再開" })).toBeVisible();
  await page.goto("/customers?q=そらね");
  await expect(page.getByText("条件に一致する得意先はありません")).toBeVisible();
  await page.goto("/customers?q=そらね&status=inactive");
  await page.getByRole("link", { name: "株式会社ソラネ計装" }).click();

  await page.getByRole("button", { name: "削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page).toHaveURL(/\/customers$/);
  await expect(page.getByText("「株式会社ソラネ計装」を削除しました")).toBeVisible();

  // 製品で使われている得意先は削除できない
  await page.getByRole("link", { name: "ヒナセ精機株式会社" }).click();
  await page.getByRole("button", { name: "削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page.getByText("この得意先はほかのデータで使われているため、削除できません")).toBeVisible();
});

test("製品: 登録して部品構成を作り、部材費を確認する", async ({ page }) => {
  await login(page, "production@arctech.example", DEMO_PASSWORD);
  await page.goto("/products/new");
  await page.getByLabel("製品コード").fill("test-unit-1");
  await choose(page, "区分", "ユニット・装置");
  await page.getByLabel("品名").fill("試験ユニット");
  await pick(page, "得意先", "C0002", /アオミネ/);
  await choose(page, "単位", "台");
  await page.getByLabel("標準販売単価(税抜)").fill("25,000");
  await page.getByLabel("標準原価").fill("18000.5");
  await page.getByLabel("製造日数").fill("10");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "試験ユニット" })).toBeVisible();
  await expect(page.getByText("TEST-UNIT-1", { exact: true })).toBeVisible();
  await expect(page.getByText("18,000.5円/台")).toBeVisible();
  const productUrl = page.url();

  await page.getByRole("link", { name: "構成を編集" }).click();
  await page.getByRole("button", { name: "部材を追加" }).click();
  await pick(page, "1行目の部材", "S45C φ20", /M00001/);
  await page.getByLabel("1行目の数量").fill("0");
  await page.getByLabel("1行目のロス率").fill("5");
  await page.getByRole("button", { name: "部材を追加" }).click();
  await pick(page, "2行目の部材", "P00019", /スライダーベース/);
  await page.getByLabel("2行目の数量").fill("2");
  await page.getByRole("button", { name: "構成を保存" }).click();
  await expect(page.getByText("0より大きい数値を入力してください")).toBeVisible();
  await page.getByLabel("1行目の数量").fill("0.5");
  await page.getByRole("button", { name: "2行目を上へ移動" }).click();
  await expect(page.getByRole("combobox", { name: "1行目の部材" })).toContainText("P00019");
  await expect(page.getByLabel("2行目の数量")).toHaveValue("0.5");
  await page.getByRole("button", { name: "構成を保存" }).click();

  // 3,900円 × 2 + 620円 × 0.5 × 1.05 = 8,125.5円
  await expect(page).toHaveURL(productUrl);
  const rows = page.getByRole("table").getByRole("row");
  await expect(rows.nth(1)).toContainText("P00019");
  await expect(rows.last()).toContainText("8,125.5円");

  // 材料側からも、使っている製品をたどれる
  await rows.nth(2).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "丸鋼 S45C φ20" })).toBeVisible();
  await page.getByRole("link", { name: /試験ユニット/ }).click();
  await expect(page).toHaveURL(productUrl);

  // 親をたどると自分自身に戻る構成は、登録できない
  await page.goto("/products?q=P00019");
  await page.getByRole("link", { name: "スライダーベース(加工品)" }).click();
  await page.getByRole("link", { name: "構成を編集" }).click();
  await page.getByRole("button", { name: "部材を追加" }).click();
  await pick(page, "2行目の部材", "TEST-UNIT-1", /試験ユニット/);
  await page.getByRole("button", { name: "構成を保存" }).click();
  await expect(page.getByText("この製品自身が含まれてしまうため登録できません")).toBeVisible();
});

test("仕入先と材料: 登録し、材料から仕入先をたどる", async ({ page }) => {
  await login(page, "purchasing@arctech.example", DEMO_PASSWORD);
  await page.goto("/suppliers/new");
  await choose(page, "区分", "外注加工");
  await page.getByLabel("仕入先名").fill("有限会社カゼノ溶接");
  await page.getByLabel("フリガナ").fill("カゼノヨウセツ");
  await page.getByLabel("郵便番号").fill("000-9002");
  await page.getByLabel("住所").fill("長野県架空市風野 1");
  await page.getByLabel("電話番号").fill("026-000-9002");
  await page.getByLabel("インボイス登録番号").fill("T123");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText("「T」と13桁の数字で入力してください")).toBeVisible();
  await page.getByLabel("インボイス登録番号").fill("");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "有限会社カゼノ溶接" })).toBeVisible();

  await page.goto("/materials/new");
  await choose(page, "区分", "ステンレス");
  await page.getByLabel("品名").fill("ステンレス角パイプ 30×30");
  await page.getByLabel("材質").fill("SUS304");
  await choose(page, "単位", "m");
  await pick(page, "標準仕入先", "かぜの", /カゼノ溶接/);
  await page.getByLabel("標準仕入単価(税抜)").fill("1,980.75");
  await page.getByLabel("発注単位").fill("4");
  await page.getByLabel("調達日数").fill("5");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ステンレス角パイプ 30×30" })).toBeVisible();
  await expect(page.getByText("1,980.75円/m(税抜)")).toBeVisible();

  await page.getByRole("link", { name: "編集" }).click();
  await expect(page.getByLabel("標準仕入単価(税抜)")).toHaveValue("1980.75");
  await page.getByLabel("安全在庫").fill("12");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("12m", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: /カゼノ溶接/ }).click();
  await expect(page.getByRole("link", { name: /ステンレス角パイプ/ })).toBeVisible();
});

test("現場と倉庫には、単価と原価を画面でも CSV でも見せない", async ({ page }) => {
  for (const account of ["worker", "warehouse"]) {
    await page.context().clearCookies();
    await login(page, `${account}@arctech.example`, DEMO_PASSWORD);

    await page.goto("/products?category=UNIT");
    expect(await page.content()).not.toContain("19,800");
    await page.getByRole("link", { name: "リニアスライダーユニット LS-180" }).click();
    await expect(page.getByText("スライダーベース(加工品)")).toBeVisible();
    await page.reload();
    // 画面に描画しないだけでなく、ブラウザに送るデータにも含めない
    const html = await page.content();
    for (const hidden of ["標準販売単価", "標準原価", "部材費", "19,800", "19800", "13,800", "13800", "9,668"]) {
      expect(html, hidden).not.toContain(hidden);
    }
    await expect(page.getByRole("link", { name: "編集" })).toHaveCount(0);

    const products = await (await page.request.get("/products/export")).text();
    expect(products).toContain("リニアスライダーユニット LS-180");
    expect(products).not.toMatch(/単価|原価|19800/);
    const materials = await (await page.request.get("/materials/export")).text();
    expect(materials).toContain("丸鋼 S45C φ20");
    expect(materials).not.toMatch(/単価|原価/);
  }
});

test("社員: 部署の追加、登録、ログインアカウントの発行、退職処理", async ({ page, browser }) => {
  await login(page, "hr@arctech.example", DEMO_PASSWORD);
  await page.goto("/employees/departments");
  await page.getByRole("button", { name: "部署を追加" }).click();
  await page.getByLabel("10番目の部署名").fill("営業部");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("同じ名前の部署があります")).toBeVisible();
  await page.getByLabel("10番目の部署名").fill("試作開発部");
  await page.getByRole("button", { name: "変更を保存" }).click();
  await expect(page.getByText("部署を変更しました")).toBeVisible();

  await page.goto("/employees/new");
  await page.getByLabel("氏名").fill("浜口 楓");
  await page.getByLabel("フリガナ").fill("ハマグチ カエデ");
  await choose(page, "部署", "試作開発部");
  await page.getByLabel("入社日").fill("2024-04-01");
  await page.getByLabel("メールアドレス").fill("hamaguchi@arctech.example");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "浜口 楓" })).toBeVisible();
  await expect(page.getByText("2024/04/01")).toBeVisible();
  // アカウントの発行はシステム管理者だけが行う
  await expect(page.getByRole("link", { name: "アカウントを登録" })).toHaveCount(0);
  const employeeUrl = page.url();

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await login(admin, "admin@arctech.example", DEMO_PASSWORD);
  await admin.goto(employeeUrl);
  await admin.getByRole("link", { name: "アカウントを登録" }).click();
  await expect(admin.getByLabel("ログインID(メールアドレス)")).toHaveValue("hamaguchi@arctech.example");
  await expect(admin.getByRole("combobox", { name: "社員" })).toContainText("浜口 楓");
  await admin.getByRole("checkbox", { name: /^製造作業者/ }).click();
  await admin.getByRole("button", { name: "登録する" }).click();
  await admin.getByRole("button", { name: "控えたので閉じる" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "浜口 楓" })).toBeVisible();

  // 退職処理をすると、アカウントも同時に止まる
  await page.reload();
  await page.getByRole("button", { name: "退職処理" }).click();
  await expect(page.getByText("ログインアカウントも、直ちに利用停止になります")).toBeVisible();
  await page.getByLabel("退職日").fill("2024-03-31");
  await page.getByRole("button", { name: "退職処理を行う" }).click();
  await expect(page.getByText("退職日は入社日以降の日付にしてください")).toBeVisible();
  await page.getByLabel("退職日").fill("2026-03-31");
  await page.getByRole("button", { name: "退職処理を行う" }).click();
  await expect(page.getByRole("button", { name: "退職の取り消し" })).toBeVisible();
  await admin.reload();
  await expect(admin.getByRole("button", { name: "利用再開" })).toBeVisible();
  await admin.getByRole("button", { name: "利用再開" }).click();
  await admin.getByRole("button", { name: "利用を再開する" }).click();
  await expect(admin.getByText("退職済みの社員のアカウントは再開できません")).toBeVisible();
  await adminContext.close();
});
