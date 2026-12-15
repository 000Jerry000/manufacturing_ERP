import "server-only";
import { cancelProductionCost, confirmProductionCost } from "@/features/costs/service";
import { notify } from "@/features/notifications/service";
import type { MaterialConsumption } from "@/features/production/material-schema";
import { productionLabel, transitionProduction } from "@/features/production/service";
import { loadFlowSetting } from "@/features/settings/service";
import type { Prisma } from "@/generated/prisma/client";
import { businessToday, formatDecimal } from "@/lib/format";
import { Decimal, type DecimalInput, sum, toDecimal } from "@/lib/money";
import { assertStatus, usersWithPermission } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db } from "@/server/db";
import { lockRow } from "@/server/locks";
import { postMovements } from "@/server/stock";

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

type Completion = {
  productionOrderId: string;
  /** 合格した数 */
  passed: DecimalInput;
  /** 完成品を入庫する倉庫と、承認した最終検査。最終検査を省いた指示書では持たない */
  warehouseId?: string;
  inspectionId?: string;
  /** 使った部材のうち、まだ出庫していない分 */
  consumptions?: MaterialConsumption[];
  /** 製造の開始日時。最後の工程の完了と同時に完成にするときに渡す */
  startedAt?: Date;
};

/**
 * 指示書を完成にする。次の処理を 1 つのトランザクションで行うため、途中で失敗したら、どれも反映しない。
 * 在庫と連動しない指示書では、1 と 2 を行わない。
 *
 * 1. 使った部材のうち、まだ出庫していない分を在庫から引き、入出庫の記録を残す
 * 2. 合格した分に指示書のロットを付け、標準原価で入庫する。実際の原価との差は、製造原価の画面で確認する
 * 3. 指示書の状態と完成数を更新する
 * 4. 実際原価を確定する
 * 5. 受注の進み具合を記録し、次に作業する人へ知らせる
 */
export async function completeProduction(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  { productionOrderId, warehouseId, inspectionId, consumptions = [], startedAt, ...completion }: Completion,
) {
  const order = await tx.productionOrder.findUniqueOrThrow({
    where: { id: productionOrderId },
    include: {
      item: true,
      salesOrderLine: { include: { salesOrder: true } },
      materials: { include: { item: true } },
    },
  });
  const passed = toDecimal(completion.passed);
  const used = order.linksInventory ? checkConsumptions(order.materials, consumptions) : [];
  if (order.linksInventory) {
    const base = { movedOn: businessToday(nowOf(context)), productionOrderId: order.id, inspectionId };
    await postMovements(tx, context, [
      ...used.map((line) => ({
        ...base,
        type: "ISSUE" as const,
        itemId: line.material.itemId,
        warehouseId: line.warehouseId,
        quantity: toDecimal(line.quantity).neg(),
        reason: `${productionLabel(order)} の完成で消費`,
      })),
      ...(passed.gt(0)
        ? [
            {
              ...base,
              type: "PRODUCTION" as const,
              itemId: order.itemId,
              warehouseId: warehouseId!,
              quantity: passed,
              unitCost: order.item.standardCost,
              newLot: { productionOrderId: order.id },
              reason: `${productionLabel(order)} の完成`,
            },
          ]
        : []),
    ]);
    for (const line of used) {
      await tx.productionOrderMaterial.update({
        where: { id: line.material.id },
        data: { issuedQuantity: { increment: line.quantity } },
      });
    }
  }
  await transitionProduction(tx, context, order, {
    from: ["RELEASED", "IN_PROGRESS", "INSPECTION"],
    to: "COMPLETED",
    invalid: "すべての工程が完了した指示書ではありません。",
    verb: "完成にしました",
    data: { completedQuantity: passed.toString(), completedAt: nowOf(context), ...(startedAt && { startedAt }) },
    details: {
      完成数: `${formatDecimal(passed)}${order.item.unit}`,
      ...Object.fromEntries(
        used.map(({ material, quantity }) => [
          `${material.item.name}の消費`,
          `${formatDecimal(quantity)}${material.item.unit}`,
        ]),
      ),
    },
  });
  await confirmProductionCost(tx, context, order.id);
  if (order.salesOrderLine && passed.gt(0)) {
    await auditOrderProgress(tx, context, order.salesOrderLine, "0", passed);
  }
  if (passed.lt(order.quantity) && order.createdById && order.createdById !== context.actor?.id) {
    await notify(tx, context, [order.createdById], {
      category: "PRODUCTION",
      title: "完成数が製造数を下回りました",
      body: `${productionLabel(order)}: 製造数 ${formatDecimal(order.quantity)}${order.item.unit}、完成数 ${formatDecimal(passed)}${order.item.unit}`,
      href: `/production-orders/${order.id}`,
    });
  }
  if (order.salesOrderLine && passed.gt(0)) {
    const shippers = await usersWithPermission(tx, "shipments.edit");
    const { salesOrderId } = order.salesOrderLine;
    await notify(
      tx,
      context,
      shippers.filter((id) => id !== context.actor?.id),
      {
        category: "SALES",
        title: "受注した製品が完成しました",
        body: `${productionLabel(order)}: ${formatDecimal(passed)}${order.item.unit}`,
        href: order.linksInventory ? `/shipments/new?order=${salesOrderId}` : `/sales-orders/${salesOrderId}`,
      },
    );
  }
}

type Material = Prisma.ProductionOrderMaterialGetPayload<{ include: { item: true } }>;

/** 完成までに使った部材の入力を確かめる。一度も出庫していない部材は、使った数の入力を求める */
function checkConsumptions(materials: Material[], consumptions: MaterialConsumption[]) {
  const used = consumptions
    .filter((line) => line.quantity !== "0")
    .map((line, index, all) => {
      const material = materials.find((item) => item.id === line.materialId);
      if (!material || all.findIndex((other) => other.materialId === line.materialId) !== index) {
        throw new BusinessError("指示書の部材が変更されています。画面を再読み込みしてください。");
      }
      assertIssued(material, line.issued);
      return { ...line, material };
    });
  const unissued = materials.find(
    (line) =>
      line.issuedQuantity.isZero() && line.requiredQuantity.gt(0) && !used.some((row) => row.material.id === line.id),
  );
  if (unissued) {
    throw new BusinessError(
      `部材「${unissued.item.code} ${unissued.item.name}」の出庫が登録されていません。使った数を入力してください。`,
    );
  }
  return used;
}

/** 受注の明細のために完成した数の変化を、受注の履歴に残す。進み具合は、指示書の完成数から計算する */
async function auditOrderProgress(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  line: Prisma.SalesOrderLineGetPayload<{ include: { salesOrder: true } }>,
  removed: DecimalInput,
  added: DecimalInput,
) {
  const { _sum } = await tx.productionOrder.aggregate({
    where: { salesOrderLineId: line.id, status: "COMPLETED" },
    _sum: { completedQuantity: true },
  });
  const after = toDecimal(_sum.completedQuantity ?? 0);
  const before = after.sub(toDecimal(added)).add(toDecimal(removed));
  const label = `${line.salesOrder.number} ${line.salesOrder.subject}`;
  const progress = (value: Decimal) => `${formatDecimal(value)} / ${formatDecimal(line.quantity)}${line.unit}`;
  await writeAudit(tx, context, {
    action: "UPDATE",
    entityType: "salesOrder",
    entityId: line.salesOrderId,
    entityLabel: label,
    summary: `受注「${label}」の明細${line.lineNumber}「${line.name}」の完成数が ${progress(after)} になりました`,
    changes: { [`明細${line.lineNumber}の完成数`]: { before: progress(before), after: progress(after) } },
  });
}

/** 完成を取り消し、すべての工程が終わった状態に戻す。在庫の入出庫は、呼び出し側で取り消す */
export async function revertCompletion(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  productionOrderId: string,
  verb: string,
  details?: Record<string, string>,
) {
  const order = await tx.productionOrder.findUniqueOrThrow({
    where: { id: productionOrderId },
    include: {
      item: true,
      salesOrderLine: { include: { salesOrder: true, productionOrders: { where: { status: "COMPLETED" } } } },
    },
  });
  // 在庫と連動するときは、在庫の不足で止まる。連動しないときは、計上した数を完成数が下回らないかを確かめる
  const line = order.linksInventory ? null : order.salesOrderLine;
  const others = line?.productionOrders.filter((row) => row.id !== order.id) ?? [];
  if (line && toDecimal(line.shippedQuantity).gt(sum(others.map((row) => row.completedQuantity)))) {
    throw new BusinessError("売上を計上しているため、完成を取り消せません。先に売上のもとの出荷を取り消してください。");
  }
  await transitionProduction(tx, context, order, {
    from: ["COMPLETED"],
    to: "INSPECTION",
    invalid: "完成した指示書ではありません。",
    verb,
    data: { completedQuantity: 0, completedAt: null },
    details,
  });
  await cancelProductionCost(tx, context, order.id);
  if (order.salesOrderLine && order.completedQuantity.gt(0)) {
    await auditOrderProgress(tx, context, order.salesOrderLine, order.completedQuantity, "0");
  }
}

/** 最後の工程が終わったら、最終検査を待たずに完成にする指示書か。在庫と連動するものは、必ず検査をする */
export const skipsInspection = async (tx: Prisma.TransactionClient, order: { linksInventory: boolean }) =>
  !order.linksInventory && !(await loadFlowSetting(tx)).requiresFinalInspection;

type Target = { id: string; version: number };

/** 完成を取り消して実績を直したあとなどに、もう一度完成にする */
export async function finishProductionOrder(context: ServiceContext, { id, version }: Target) {
  await db.$transaction(async (tx) => {
    await lockRow(tx, "production_orders", id, version);
    const order = await tx.productionOrder.findUniqueOrThrow({
      where: { id },
      include: {
        operations: { orderBy: { sequence: "asc" } },
        inspections: { where: { type: "FINAL", status: { not: "CANCELLED" } } },
      },
    });
    assertStatus(order.status, ["INSPECTION"], "すべての工程が完了した指示書だけ、完成にできます。");
    const [inspection] = order.inspections;
    if (inspection) throw new BusinessError(`最終検査「${inspection.number}」を登録しています。検査を承認すると完成になります。`);
    if (!(await skipsInspection(tx, order))) {
      throw new BusinessError("この指示書は、最終検査をしてから完成にします。最終検査を登録してください。");
    }
    await completeProduction(tx, context, {
      productionOrderId: id,
      passed: order.operations.at(-1)!.goodQuantity,
    });
  });
}

/** 検査をせずに完成にした指示書を、実績を直せる状態に戻す */
export async function reopenProductionOrder(context: ServiceContext, { id, version }: Target, reason: string) {
  await db.$transaction(async (tx) => {
    const found = await tx.productionOrder.findUnique({ where: { id }, include: { salesOrderLine: true } });
    // 同時に売上を計上できないよう、受注、指示書の順にロックする
    if (found?.salesOrderLine) await lockRow(tx, "sales_orders", found.salesOrderLine.salesOrderId);
    await lockRow(tx, "production_orders", id, version);
    const order = await tx.productionOrder.findUniqueOrThrow({
      where: { id },
      include: { inspections: { where: { type: "FINAL", status: "APPROVED" } } },
    });
    const [inspection] = order.inspections;
    if (inspection || order.linksInventory) {
      throw new BusinessError("最終検査で完成にした指示書です。完成を取り消すには、その検査を取り消してください。");
    }
    await revertCompletion(tx, context, id, "完成を取り消しました", { 取消の理由: reason });
  });
}
