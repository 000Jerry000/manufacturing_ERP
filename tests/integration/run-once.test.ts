import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BusinessError } from "@/server/context";
import { db } from "@/server/db";
import { contextFor } from "../support/actors";
import { accounting, confirmSalesOrder, newCustomer, shipmentInput, today, warehouse } from "../support/flows";
import { submit } from "../support/send";
import { newProduct, stock } from "../support/workshop";

/** 応答が届かずに、もう一度送ったときの扱い */

const { createPaymentAction } = await import("@/features/payments/actions");
const { createShipmentAction } = await import("@/features/shipments/actions");
const { createUserAction } = await import("@/features/users/actions");
const { authorizedAction } = await import("@/server/authorized");

afterAll(() => db.$disconnect());
afterEach(() => void vi.restoreAllMocks());

const admin = await contextFor("admin");
let customerId: string;
beforeAll(async () => {
  customerId = (await newCustomer()).id;
});

const payment = (amount = "1000") => ({
  customerId,
  receivedOn: today,
  method: "TRANSFER" as const,
  amount,
  feeAmount: "",
  payerName: "",
  notes: "",
  allocations: [],
});
const countPayments = () => db.payment.count({ where: { customerId } });
const requestOf = (key: string) => db.operationRequest.findUnique({ where: { key } });

describe("同じ番号の送信", () => {
  it("2 回目は登録せず、1 回目と同じ結果を返す。番号が違えば、同じ内容でも別の登録になる", async () => {
    const before = await countPayments();
    const key = randomUUID();
    const first = await submit(accounting, createPaymentAction, payment(), key);
    expect(first.ok).toBe(true);
    expect(await submit(accounting, createPaymentAction, payment(), key)).toEqual(first);
    expect(await countPayments()).toBe(before + 1);
    expect((await submit(accounting, createPaymentAction, payment(), randomUUID())).ok).toBe(true);
    expect(await countPayments()).toBe(before + 2);
  });

  it("1 回目が終わる前に届いた 2 回目は、登録せずに待ってもらい、終わったあとに同じ結果を返す", async () => {
    const before = await countPayments();
    const key = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => submit(accounting, createPaymentAction, payment(), key)));
    expect(await countPayments()).toBe(before + 1);
    const done = results.find((row) => row.ok)!;
    for (const row of results.filter((result) => !result.ok)) expect(row).toMatchObject({ isUnsettled: true });
    expect(await submit(accounting, createPaymentAction, payment(), key)).toEqual(done);
  });

  it("内容か利用者が違えば、前の結果を返さない", async () => {
    const before = await countPayments();
    const key = randomUUID();
    await submit(accounting, createPaymentAction, payment(), key);
    for (const [person, input] of [
      [accounting, payment("2000")],
      [admin, payment()],
    ] as const) {
      const result = await submit(person, createPaymentAction, input, key);
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("送信の内容を確認できません") });
    }
    expect(await countPayments()).toBe(before + 1);
  });

  it("断られた登録は、理由を解消したあと、同じ番号でもう一度送れる", async () => {
    const product = await newProduct("あとから届く製品");
    const { code } = await db.item.findUniqueOrThrow({ where: { id: product } });
    const order = await confirmSalesOrder(customerId, [{ product: code, quantity: "5" }]);
    const key = randomUUID();
    const input = await shipmentInput(order, ["5"]);
    const refusal = await submit(warehouse, createShipmentAction, input, key);
    expect(refusal).toMatchObject({ ok: false, error: expect.stringContaining("在庫が不足しています") });
    expect(await requestOf(key)).toBeNull();
    await stock(product, "5");
    expect((await submit(warehouse, createShipmentAction, input, key)).ok).toBe(true);
    expect(await db.shipment.count({ where: { salesOrderId: order.orderId } })).toBe(1);
  });
});

describe("残す内容", () => {
  it("仮パスワードは残さず、2 回目には、処理が終わったことだけを伝える", async () => {
    const input = {
      name: "試験 花子",
      nameKana: "シケン ハナコ",
      email: `once-${randomUUID().slice(0, 8)}@arctech.example`,
      employeeId: "",
      roleCodes: ["SALES"],
    };
    const key = randomUUID();
    const first = await submit(admin, createUserAction, input, key);
    if (!first.ok) throw new Error(first.error);
    expect(first.data.temporaryPassword).toEqual(expect.any(String));
    const row = (await requestOf(key))!;
    expect([row.completedAt !== null, row.result]).toEqual([true, null]);
    expect(JSON.stringify(row)).not.toContain(first.data.temporaryPassword!);
    const second = await submit(admin, createUserAction, input, key);
    expect(second).toMatchObject({ ok: false, error: expect.stringContaining("処理は終わっています") });
    expect(await db.user.count({ where: { email: input.email } })).toBe(1);
  });

  it("24 時間を過ぎた番号は消す", async () => {
    const [old, recent] = [randomUUID(), randomUUID()];
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);
    const row = { userId: accounting.actor.id, contentHash: "0".repeat(64) };
    await db.operationRequest.createMany({
      data: [
        { ...row, key: old, createdAt: hoursAgo(25) },
        { ...row, key: recent, createdAt: hoursAgo(23) },
      ],
    });
    await submit(accounting, createPaymentAction, payment());
    expect([await requestOf(old), (await requestOf(recent))?.key]).toEqual([null, recent]);
  });
});

it("思いがけないエラーのあとは、登録が終わったかどうか分からないため、同じ番号では処理しない", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const handler = vi.fn(async (): Promise<null> => {
    throw new Error("接続が切れました");
  });
  const action = authorizedAction({ permission: null, schema: z.object({ name: z.string() }), handler });
  const key = randomUUID();
  expect(await submit(accounting, action, { name: "A" }, key)).toMatchObject({ ok: false });
  expect(await submit(accounting, action, { name: "A" }, key)).toMatchObject({ ok: false, isUnsettled: true });
  expect(handler).toHaveBeenCalledTimes(1);

  // 業務エラーは、何も登録せずに終わっているため、もう一度処理する
  handler.mockRejectedValue(new BusinessError("数を確認してください。"));
  const another = randomUUID();
  await submit(accounting, action, { name: "A" }, another);
  expect(await submit(accounting, action, { name: "A" }, another)).toMatchObject({ error: "数を確認してください。" });
  expect(handler).toHaveBeenCalledTimes(3);
});
