import "server-only";
import { listActiveWarehouses } from "@/features/inventory/queries";
import type { MaterialMovementInput } from "@/features/production/material-schema";
import { refreshProductionStatus } from "@/features/production/progress";
import type { ProductionOrderDetail } from "@/features/production/queries";
import { productionLabel } from "@/features/production/service";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal } from "@/lib/format";
import { Decimal, type DecimalInput, toDecimal } from "@/lib/money";
import { assertStatus } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { type NewMovement, partsToReturn, postMovements } from "@/server/stock";

/** 同じ部材を、2 人が同時に出庫したり、完成の登録でもう一度消費したりしないようにする */
export function assertIssued(
  material: { issuedQuantity: DecimalInput; item: { name: string; unit: string } },
  shown: DecimalInput,
) {
  if (toDecimal(material.issuedQuantity).eq(toDecimal(shown))) return;
  throw new BusinessError(
    `画面を開いたあとに、「${material.item.name}」の出庫か戻しが登録されました(出庫済 ${formatDecimal(material.issuedQuantity)}${material.item.unit})。画面を再読み込みして、数を確かめてください。`,
  );
}

/** 製造に使う部材の出庫と、余った分の戻し */
export async function moveMaterials(context: ServiceContext, input: MaterialMovementInput) {
  return db.$transaction(async (tx) => {
    await lockRow(tx, "production_orders", input.productionOrderId);
    const order = await tx.productionOrder.findUniqueOrThrow({
      where: { id: input.productionOrderId },
      include: { item: true, materials: { include: { item: true } } },
    });
    assertStatus(
      order.status,
      ["RELEASED", "IN_PROGRESS", "INSPECTION"],
      "製造指示を発行してから完成するまでの間だけ、部材を出し入れできます。",
    );
    const dateError =
      input.movedOn > businessToday(nowOf(context))
        ? "今日までの日付を入力してください。"
        : order.releasedAt && input.movedOn < businessToday(order.releasedAt)
          ? "製造指示を発行した日以降の日付を入力してください。"
          : null;
    if (dateError) throw new BusinessError(dateError, { movedOn: dateError });

    const isIssue = input.direction === "ISSUE";
    const verb = isIssue ? "出庫" : "戻し";
    const moved: { materialId: string; name: string; unit: string; quantity: Decimal }[] = [];
    const movements: NewMovement[] = [];
    for (const [index, line] of input.lines.entries()) {
      if (line.quantity === "0") continue;
      const material = order.materials.find((row) => row.id === line.materialId);
      if (!material || moved.some((row) => row.materialId === line.materialId)) {
        throw new BusinessError("製造指示の部材が変更されています。画面を再読み込みしてください。");
      }
      assertIssued(material, line.issued);
      const quantity = toDecimal(line.quantity);
      const issued = toDecimal(material.issuedQuantity);
      if (!isIssue && quantity.gt(issued)) {
        const message = `出庫した数(${formatDecimal(issued)}${material.item.unit})以下で入力してください`;
        throw new BusinessError(`${material.item.name}: ${message}。`, { [`lines.${index}.quantity`]: message });
      }
      moved.push({ materialId: material.id, name: material.item.name, unit: material.item.unit, quantity });
      const movement = {
        type: input.direction,
        itemId: material.itemId,
        warehouseId: line.warehouseId,
        movedOn: input.movedOn,
        reason: `${productionLabel(order)} への部材の${verb}`,
        productionOrderId: order.id,
      };
      if (isIssue) {
        movements.push({ ...movement, quantity: quantity.neg() });
        continue;
      }
      const unitCost = await issuedUnitCost(tx, order.id, material.itemId);
      const parts = await partsToReturn(tx, issuedTo(order.id, material.itemId), quantity);
      movements.push(...parts.map((part) => ({ ...movement, ...part, unitCost })));
    }
    await postMovements(tx, context, movements);
    for (const row of moved) {
      await tx.productionOrderMaterial.update({
        where: { id: row.materialId },
        data: { issuedQuantity: { increment: (isIssue ? row.quantity : row.quantity.neg()).toString() } },
      });
    }
    await refreshProductionStatus(tx, context, order.id);
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "productionOrder",
      entityId: order.id,
      entityLabel: productionLabel(order),
      summary: `製造指示「${productionLabel(order)}」の部材の${verb}を登録しました`,
      changes: Object.fromEntries(
        moved.map((row) => [`${row.name}の${verb}`, { before: "", after: `${formatDecimal(row.quantity)}${row.unit}` }]),
      ),
    });
  });
}

/** この製造指示への出庫と、戻した分 */
const issuedTo = (productionOrderId: string, itemId: string) =>
  ({ productionOrderId, itemId, type: { in: ["ISSUE", "RETURN"] } }) satisfies Prisma.StockMovementWhereInput;

/** 戻した分だけ原価が減るよう、この製造指示で出庫したときの平均単価を使う */
async function issuedUnitCost(tx: Prisma.TransactionClient, productionOrderId: string, itemId: string) {
  const { _sum } = await tx.stockMovement.aggregate({
    where: issuedTo(productionOrderId, itemId),
    _sum: { quantity: true, amount: true },
  });
  const quantity = toDecimal(_sum.quantity ?? 0);
  if (quantity.isZero()) throw new BusinessError("出庫した記録が見つかりません。");
  return toDecimal(_sum.amount ?? 0).div(quantity).toDecimalPlaces(4);
}

type MaterialRow = ProductionOrderDetail["materials"][number];

/** 部材を出し入れする画面の、部材ごとの倉庫の選択肢と、入力の初期値 */
export async function materialChoices(lines: MaterialRow[], direction: "ISSUE" | "RETURN" = "ISSUE") {
  const [warehouses, locations, balances] = await Promise.all([
    listActiveWarehouses(),
    db.itemLocation.findMany({
      where: { itemId: { in: lines.map((line) => line.itemId) } },
      include: { location: { select: { code: true } } },
    }),
    db.stockBalance.findMany({
      where: { itemId: { in: lines.map((line) => line.itemId) }, quantity: { gt: 0 }, warehouse: { isActive: true } },
      orderBy: [{ quantity: "desc" }, { warehouse: { code: "asc" } }],
    }),
  ]);
  const materials = lines.map(({ item, ...line }) => ({
    id: line.id,
    code: item.code,
    name: item.name,
    unit: item.unit,
    required: line.requiredQuantity.toString(),
    issued: line.issuedQuantity.toString(),
    warehouses: warehouses.map((warehouse) => {
      const balance = balances.find((row) => row.itemId === item.id && row.warehouseId === warehouse.id);
      const place = locations.find((row) => row.itemId === item.id && row.warehouseId === warehouse.id);
      return {
        value: warehouse.id,
        label: `${[warehouse.name, place?.location.code].filter(Boolean).join(" ")}(在庫 ${formatDecimal(balance?.quantity ?? 0)}${item.unit})`,
      };
    }),
  }));
  const defaults = lines.map((line) => {
    const remaining = Decimal.max(toDecimal(line.requiredQuantity).sub(toDecimal(line.issuedQuantity)), 0);
    const stocked = balances.find((row) => row.itemId === line.itemId);
    const standard = warehouses.find((row) => row.defaultItemType === line.item.type);
    return {
      materialId: line.id,
      warehouseId: stocked?.warehouseId ?? standard?.id ?? "",
      issued: line.issuedQuantity.toString(),
      quantity: direction === "RETURN" || remaining.isZero() ? "" : remaining.toString(),
    };
  });
  return { materials, defaults };
}
