import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { Client } from "pg";
import { DEMO_PASSWORD, testEnvironment } from "../support/test-env";
import { choose, expect, loginAs, pick, test } from "./helpers";

/**
 * 得意先、仕入先、製品、材料の、登録、参照、変更、停止、削除。
 * 画面の表示だけでなく、操作のたびに PostgreSQL の行を直接読んで、保存された値を確かめる。
 */
const client = new Client({ connectionString: testEnvironment("erp_e2e").DATABASE_URL });
test.beforeAll(() => client.connect());
test.afterAll(() => client.end());

type Row = Record<string, unknown>;

const ITEM = "SELECT i.*, d.* FROM items i JOIN";
const QUERIES = {
  customers: "SELECT * FROM customers i WHERE i.code = $1",
  suppliers: "SELECT * FROM suppliers i WHERE i.code = $1",
  products: `${ITEM} products d ON d.item_id = i.id WHERE i.code = $1`,
  materials: `${ITEM} materials d ON d.item_id = i.id WHERE i.code = $1`,
} as const;
type Master = keyof typeof QUERIES;

/** 保存された行。なければ null */
async function stored(master: Master, code: string): Promise<Row | null> {
  const { rows } = await client.query<Row>(QUERIES[master], [code]);
  expect(rows.length, "同じコードの行は 1 件まで").toBeLessThan(2);
  return rows[0] ?? null;
}

async function auditActions(id: unknown) {
  const { rows } = await client.query<{ action: string }>("SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY occurred_at, id", [id]);
  return rows.map((row) => row.action);
}

type Case = {
  master: Master;
  account: string;
  name: string;
  /** 画面で入力し、保存されるはずの値を返す */
  create: (page: Page, code: string, name: string) => Promise<Row>;
  change: (page: Page) => Promise<Row>;
  /** 一覧の検索に使う、停止と再開のボタンの名前 */
  stop: [open: string, confirm: string, resume: string];
  /** ほかのデータで使われていて、削除できないもの */
  inUse: string;
};

const address = async (page: Page, kana: string) => {
  await page.getByLabel("フリガナ").fill(kana);
  await page.getByLabel("郵便番号").fill("000-9100");
  await page.getByLabel("住所").fill("東京都架空区検証 2-3");
  await page.getByLabel("電話番号").fill("03-0000-9100");
};
const ADDRESS = { postal_code: "000-9100", address: "東京都架空区検証 2-3", phone: "03-0000-9100" };

const CASES: Case[] = [
  {
    master: "customers",
    account: "sales",
    name: "得意先",
    create: async (page, code, name) => {
      await page.getByLabel("得意先コード").fill(code);
      await page.getByLabel("得意先名").fill(name);
      await address(page, "ケンショウ");
      await choose(page, "締日", "20日");
      await choose(page, "支払月", "翌月");
      await choose(page, "支払日", "末日");
      await page.getByLabel("与信限度額").fill("1,234,567");
      return { name, name_kana: "ケンショウ", ...ADDRESS, closing_day: 20, payment_month_offset: 1, payment_day: 31, credit_limit: "1234567" };
    },
    change: async (page) => {
      await page.getByLabel("与信限度額").fill("");
      await page.getByLabel("先方担当者").fill("検証 太郎 <b>&\"'");
      return { credit_limit: null, contact_name: "検証 太郎 <b>&\"'" };
    },
    stop: ["取引停止", "取引停止にする", "再開"],
    inUse: "C0001",
  },
  {
    master: "suppliers",
    account: "purchasing",
    name: "仕入先",
    create: async (page, code, name) => {
      await page.getByLabel("仕入先コード").fill(code);
      await page.getByLabel("仕入先名").fill(name);
      await choose(page, "区分", "外注加工");
      await address(page, "ケンショウ");
      await page.getByLabel("インボイス登録番号").fill("t1234567890123");
      return { name, name_kana: "ケンショウ", ...ADDRESS, category: "SUBCONTRACT", invoice_registration_number: "T1234567890123" };
    },
    change: async (page) => {
      await page.getByLabel("電話番号").fill("03-0000-9999");
      await page.getByLabel("インボイス登録番号").fill("");
      return { phone: "03-0000-9999", invoice_registration_number: null };
    },
    stop: ["取引停止", "取引停止にする", "再開"],
    inUse: "S0001",
  },
  {
    master: "products",
    account: "production",
    name: "製品",
    create: async (page, code, name) => {
      await page.getByLabel("製品コード").fill(code);
      await choose(page, "区分", "ユニット・装置");
      await page.getByLabel("品名").fill(name);
      await pick(page, "得意先", "C0002", /C0002/);
      await choose(page, "単位", "台");
      await page.getByLabel("標準販売単価(税抜)").fill("25,000.25");
      await page.getByLabel("標準原価").fill("18,000.5");
      await page.getByLabel("製造日数").fill("10");
      const { rows } = await client.query<{ id: string }>("SELECT id FROM customers WHERE code = 'C0002'");
      return { name, type: "PRODUCT", unit: "台", standard_price: "25000.25", standard_cost: "18000.50", lead_time_days: 10, customer_id: rows[0]!.id };
    },
    change: async (page) => {
      await page.getByLabel("図番").fill("QA-1");
      await page.getByLabel("標準販売単価(税抜)").fill("26000");
      return { drawing_number: "QA-1", standard_price: "26000.00" };
    },
    stop: ["使用停止", "使用停止にする", "再開"],
    inUse: "P00001",
  },
  {
    master: "materials",
    account: "purchasing",
    name: "材料",
    create: async (page, code, name) => {
      await page.getByLabel("材料コード").fill(code);
      await choose(page, "区分", "ステンレス");
      await page.getByLabel("品名").fill(name);
      await page.getByLabel("材質").fill("SUS304");
      await choose(page, "単位", "m");
      await pick(page, "標準仕入先", "S0001", /S0001/);
      await page.getByLabel("標準仕入単価(税抜)").fill("1,980.75");
      await page.getByLabel("発注単位").fill("4.5");
      await page.getByLabel("調達日数").fill("5");
      const { rows } = await client.query<{ id: string }>("SELECT id FROM suppliers WHERE code = 'S0001'");
      return { name, type: "MATERIAL", grade: "SUS304", unit: "m", standard_cost: "1980.75", order_lot: "4.500", lead_time_days: 5, default_supplier_id: rows[0]!.id };
    },
    change: async (page) => {
      await page.getByLabel("発注点").fill("20.125");
      await page.getByLabel("安全在庫").fill("12");
      return { reorder_point: "20.125", safety_stock: "12.000" };
    },
    stop: ["使用停止", "使用停止にする", "再開"],
    inUse: "M00001",
  },
];

for (const { master, account, name: label, create, change, stop, inUse } of CASES) {
  test(`${label}: 画面の操作と、データベースの行が一致する`, async ({ page, context }) => {
    test.slow();
    const code = `QA-${randomUUID().slice(0, 6).toUpperCase()}`;
    const name = `検証用の${label} ${code}`;
    await loginAs(page, account, DEMO_PASSWORD);

    // 登録
    await page.goto(`/${master}/new`);
    const expected = await create(page, code, name);
    expect(await stored(master, code), "保存する前").toBeNull();
    await page.getByRole("button", { name: "登録する" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    const created = (await stored(master, code))!;
    expect(created).toMatchObject({ ...expected, is_active: true, version: 1 });
    expect(await auditActions(created.id)).toEqual(["CREATE"]);
    const url = page.url();
    expect(url).toContain(String(created.id));

    // 参照: 一覧の検索と、開き直した詳細
    await page.goto(`/${master}?q=${code}`);
    await page.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

    // 同じコードは登録できず、行も増えない
    const second = await context.newPage();
    await second.goto(`/${master}/new`);
    await create(second, code, `${name} 2`);
    await second.getByRole("button", { name: "登録する" }).click();
    await expect(second.getByText(/既に使われています|使用されています/).first()).toBeVisible();
    expect(await stored(master, code)).toEqual(created);

    // 変更: 変えた項目だけが変わる。先に開いていた画面からは上書きできない
    await second.goto(`${url}/edit`);
    second.once("dialog", (dialog) => dialog.accept());
    await page.goto(`${url}/edit`);
    const changes = await change(page);
    await page.getByRole("button", { name: "変更を保存" }).click();
    await expect(page).toHaveURL(url);
    const updated = (await stored(master, code))!;
    expect(updated).toEqual({ ...created, ...changes, version: 2, updated_at: updated.updated_at });
    expect(await auditActions(created.id)).toEqual(["CREATE", "UPDATE"]);

    await second.getByLabel("備考").fill("古い画面からの変更");
    await second.getByRole("button", { name: "変更を保存" }).click();
    await expect(second.getByText(/ほかの利用者が/).first()).toBeVisible();
    expect(await stored(master, code)).toEqual(updated);
    await second.close({ runBeforeUnload: false });

    // 停止と再開
    await page.goto(url);
    await page.getByRole("button", { name: stop[0] }).click();
    await page.getByRole("button", { name: stop[1] }).click();
    await expect(page.getByRole("button", { name: stop[2] })).toBeVisible();
    expect((await stored(master, code))!.is_active).toBe(false);
    await page.getByRole("button", { name: stop[2] }).click();
    await page.getByRole("button", { name: "再開する" }).click();
    await expect(page.getByRole("button", { name: stop[0] })).toBeVisible();
    expect((await stored(master, code))!.is_active).toBe(true);

    // 削除: 行がなくなり、監査ログは残る
    await page.getByRole("button", { name: "削除" }).click();
    await page.getByRole("button", { name: "削除する" }).click();
    await expect(page).toHaveURL(new RegExp(`/${master}$`));
    expect(await stored(master, code)).toBeNull();
    expect((await auditActions(created.id)).at(-1)).toBe("DELETE");
    expect((await page.goto(url))!.status(), "削除したあとの詳細").toBe(404);

    // 使われているものは削除できず、行も変わらない
    const used = (await stored(master, inUse))!;
    await page.goto(`/${master}/${String(used.id)}`);
    await page.getByRole("button", { name: "削除" }).click();
    await page.getByRole("button", { name: "削除する" }).click();
    await expect(page.getByText(/使われているため、削除できません/).first()).toBeVisible();
    expect(await stored(master, inUse)).toEqual(used);
  });
}
