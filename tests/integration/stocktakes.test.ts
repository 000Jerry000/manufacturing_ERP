import { afterAll, describe, expect, it } from "vitest";
import { adjustStock } from "@/features/inventory/service";
import { getStocktake } from "@/features/stocktakes/queries";
import { stocktakeCountSchema, stocktakeSchema } from "@/features/stocktakes/schema";
import * as stocktakes from "@/features/stocktakes/service";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import { management, materialWarehouse, positionOf, secondWarehouse, today, warehouse } from "../support/flows";

afterAll(() => db.$disconnect());

const start = (warehouseId: string, countDate = today) =>
  stocktakes.createStocktake(warehouse, stocktakeSchema.parse({ warehouseId, countDate, notes: "" }));

const load = async (id: string) => (await getStocktake(id))!;
const target = async (id: string) => ({ id, version: (await load(id)).version });

/** 差異を指定しない品目は、帳簿と同じ数だったものとして入力する */
async function count(id: string, found: Record<string, { quantity: string; reason?: string }>) {
  const row = await load(id);
  await stocktakes.saveStocktakeCounts(
    warehouse,
    stocktakeCountSchema.parse({
      id,
      version: row.version,
      lines: row.lines.map((line) => ({
        id: line.id,
        countedQuantity: found[line.item.code]?.quantity ?? line.bookQuantity.toString(),
        reason: found[line.item.code]?.reason ?? "",
      })),
    }),
  );
}

const stockIn = (itemId: string, warehouseId: string, quantity: string, direction: "IN" | "OUT" = "IN") =>
  adjustStock(warehouse, { itemId, warehouseId, direction, quantity, movedOn: today, reason: "棚卸の試験" });

describe("棚卸", () => {
  it("差異は、承認したときに棚卸日の入出庫として在庫に反映する", async () => {
    const short = await itemByCode("M00012");
    const found = await itemByCode("M00013");
    await stockIn(short.id, secondWarehouse.id, "10");
    const countDate = addCalendarDays(today, -1);
    const { id } = await start(secondWarehouse.id, countDate);
    const before = await positionOf(short.id);

    await expect(start(secondWarehouse.id)).rejects.toThrow("進めています");
    await expect(start(materialWarehouse.id, addCalendarDays(today, 1))).rejects.toThrow("今日まで");
    await expect(stocktakes.requestStocktakeApproval(warehouse, await target(id))).rejects.toThrow("まだ数えていない");

    // 帳簿にない品目も加えられる
    await stocktakes.addStocktakeItem(warehouse, { ...(await target(id)), itemId: found.id });
    await expect(
      stocktakes.addStocktakeItem(warehouse, { ...(await target(id)), itemId: found.id }),
    ).rejects.toThrow("既に一覧にあります");

    await count(id, { [short.code]: { quantity: "8" }, [found.code]: { quantity: "3", reason: "返却の記録もれ" } });
    await expect(stocktakes.requestStocktakeApproval(warehouse, await target(id))).rejects.toThrow(
      `理由を入力してください: ${short.code}`,
    );
    await count(id, {
      [short.code]: { quantity: "8", reason: "出庫の記録もれ" },
      [found.code]: { quantity: "3", reason: "返却の記録もれ" },
    });
    await stocktakes.requestStocktakeApproval(warehouse, await target(id));
    expect((await positionOf(short.id)).onHand.toString()).toBe(before.onHand.toString());
    await expect(count(id, {})).rejects.toThrow("実施中の棚卸だけ");

    // 差し戻すと理由が残り、もう一度申請できる
    await stocktakes.rejectStocktake(management, await target(id), "数え直してください");
    expect(await load(id)).toMatchObject({ status: "COUNTING", rejectionReason: "数え直してください" });
    await stocktakes.requestStocktakeApproval(warehouse, await target(id));
    await stocktakes.approveStocktake(management, await target(id));

    const approved = await load(id);
    expect(approved).toMatchObject({ status: "APPROVED", rejectionReason: "" });
    const movements = await db.stockMovement.findMany({
      where: { stocktakeLine: { stocktakeId: id } },
      orderBy: { quantity: "asc" },
    });
    expect(movements.map((row) => [row.itemId, row.quantity.toString(), row.type])).toEqual([
      [short.id, "-2", "STOCKTAKE"],
      [found.id, "3", "STOCKTAKE"],
    ]);
    expect(movements.every((row) => row.movedOn.toISOString().startsWith(countDate))).toBe(true);
    expect((await positionOf(short.id)).onHand.toString()).toBe(before.onHand.sub(2).toString());
    await expect(stocktakes.cancelStocktake(warehouse, await target(id), "誤り")).rejects.toThrow("取り消せません");
  });

  it("数えたあとの入出庫は差異にせず、承認のときに残っている在庫より多くは減らせない", async () => {
    const item = await itemByCode("M00014");
    await stockIn(item.id, secondWarehouse.id, "20");
    const { id } = await start(secondWarehouse.id);
    // 一覧を作ったあとの入庫は、入力したときの帳簿の数に入る
    await stockIn(item.id, secondWarehouse.id, "5");
    await count(id, { [item.code]: { quantity: "24", reason: "破損" } });
    const line = (await load(id)).lines.find((row) => row.itemId === item.id)!;
    expect(line.bookQuantity.toString()).toBe("25");

    await stockIn(item.id, secondWarehouse.id, "25", "OUT");
    await stocktakes.requestStocktakeApproval(warehouse, await target(id));
    await expect(stocktakes.approveStocktake(management, await target(id))).rejects.toThrow();
    expect((await load(id)).status).toBe("PENDING");

    await stockIn(item.id, secondWarehouse.id, "6");
    await stocktakes.approveStocktake(management, await target(id));
    const balance = await db.stockBalance.findUniqueOrThrow({
      where: { itemId_warehouseId: { itemId: item.id, warehouseId: secondWarehouse.id } },
    });
    expect(balance.quantity.toString()).toBe("5");
  });

  it("申請した本人は承認できず、取り消すと在庫は変わらない", async () => {
    const { id } = await start(secondWarehouse.id);
    await count(id, {});
    const both = {
      ...warehouse,
      actor: { ...warehouse.actor, permissions: new Set([...warehouse.actor.permissions, "stocktakes.approve" as const]) },
    };
    await stocktakes.requestStocktakeApproval(both, await target(id));
    await expect(stocktakes.approveStocktake(both, await target(id))).rejects.toThrow("自分が申請したもの");
    const movements = await db.stockMovement.count();
    await stocktakes.cancelStocktake(warehouse, await target(id), "日程の変更");
    expect(await db.stockMovement.count()).toBe(movements);
    // 取り消したあとは、同じ倉庫で新しく始められる
    const next = await start(secondWarehouse.id);
    await stocktakes.cancelStocktake(warehouse, await target(next.id), "試験の終了");
  });
});
