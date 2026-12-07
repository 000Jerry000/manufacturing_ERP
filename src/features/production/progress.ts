import "server-only";
import { productionLabel, transitionProduction } from "@/features/production/service";
import type { Prisma } from "@/generated/prisma/client";
import type { OperationStatus } from "@/generated/prisma/enums";
import { formatDecimal } from "@/lib/format";
import { type Decimal, type DecimalInput, toDecimal } from "@/lib/money";
import { assertStatus } from "@/server/approvals";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { lockRow } from "@/server/locks";

/**
 * 工程の数量と状態を変える処理。作業実績と外注の入荷は、必ずここを通す。
 *
 * - 工程で扱える数は、前の工程の良品数まで(最初の工程は製造数まで)
 * - 次の工程で使った数より、良品数を減らすことはできない
 * - 製造指示の状態は、工程の状態から決める
 */

const operationsInclude = {
  item: { select: { name: true, unit: true } },
  materials: { select: { issuedQuantity: true } },
  operations: { orderBy: { sequence: "asc" }, include: { process: { select: { name: true } } } },
} satisfies Prisma.ProductionOrderInclude;

type Order = Prisma.ProductionOrderGetPayload<{ include: typeof operationsInclude }>;

/** 製造指示の行をロックして、最新の工程を読み込む */
export async function loadProductionForUpdate(tx: Prisma.TransactionClient, id: string): Promise<Order> {
  await lockRow(tx, "production_orders", id);
  return tx.productionOrder.findUniqueOrThrow({ where: { id }, include: operationsInclude });
}

/** その工程に回ってくる数 */
export function inputQuantityOf(
  order: { quantity: DecimalInput; operations: { id: string; goodQuantity: DecimalInput }[] },
  operationId: string,
): Decimal {
  const index = order.operations.findIndex((row) => row.id === operationId);
  return toDecimal(index > 0 ? order.operations[index - 1]!.goodQuantity : order.quantity);
}

type ProgressChange = {
  operationId: string;
  /** 良品と不良の増減 */
  good: DecimalInput;
  defect: DecimalInput;
  /** 省略すると、数量に応じて「未着手」か「作業中」にする(完了した工程は完了のまま) */
  status?: OperationStatus;
};

export async function applyProgress(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  productionOrderId: string,
  change: ProgressChange,
) {
  const order = await loadProductionForUpdate(tx, productionOrderId);
  assertStatus(
    order.status,
    ["RELEASED", "IN_PROGRESS", "INSPECTION"],
    `製造指示「${productionLabel(order)}」は、製造中ではありません。`,
  );
  const index = order.operations.findIndex((row) => row.id === change.operationId);
  const operation = order.operations[index];
  if (!operation) throw new BusinessError("対象の工程が見つかりません。画面を再読み込みしてください。");
  const next = order.operations[index + 1];
  const { unit } = order.item;

  const good = toDecimal(operation.goodQuantity).add(toDecimal(change.good));
  const defect = toDecimal(operation.defectQuantity).add(toDecimal(change.defect));
  const input = inputQuantityOf(order, operation.id);
  const used = next ? toDecimal(next.goodQuantity).add(toDecimal(next.defectQuantity)) : toDecimal(0);
  if (good.isNegative() || defect.isNegative()) {
    throw new BusinessError("良品数と不良数は、0より小さくできません。");
  }
  if (good.add(defect).gt(input)) {
    const source = index > 0 ? `前の工程「${order.operations[index - 1]!.process.name}」の良品数` : "製造数";
    throw new BusinessError(
      `工程「${operation.process.name}」の良品と不良の合計(${formatDecimal(good.add(defect))}${unit})が、${source}(${formatDecimal(input)}${unit})を超えます。`,
    );
  }
  if (good.lt(used)) {
    throw new BusinessError(
      `次の工程「${next!.process.name}」で${formatDecimal(used)}${unit}を処理しているため、良品数を${formatDecimal(good)}${unit}に減らせません。`,
    );
  }
  if (next?.status === "COMPLETED" && good.gt(toDecimal(operation.goodQuantity))) {
    throw new BusinessError(`次の工程「${next.process.name}」が完了しているため、良品を追加できません。`);
  }

  const hasStarted = good.add(defect).gt(0);
  const status =
    change.status ??
    (operation.status === "COMPLETED" ? "COMPLETED" : hasStarted ? "IN_PROGRESS" : operation.status);
  const now = nowOf(context);
  await tx.productionOrderOperation.update({
    where: { id: operation.id },
    data: {
      goodQuantity: good.toString(),
      defectQuantity: defect.toString(),
      status,
      startedAt: status === "PENDING" ? null : (operation.startedAt ?? now),
      completedAt: status === "COMPLETED" ? (operation.completedAt ?? now) : null,
    },
  });
  await refreshProductionStatus(tx, context, productionOrderId);
}

/** 工程と出庫の状態に合わせて、製造指示の状態を進める、または戻す */
export async function refreshProductionStatus(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  productionOrderId: string,
) {
  const order = await loadProductionForUpdate(tx, productionOrderId);
  const isStarted =
    order.operations.some((row) => row.status !== "PENDING") ||
    order.materials.some((row) => !row.issuedQuantity.isZero());
  const isFinished = order.operations.every((row) => row.status === "COMPLETED");
  const to = isFinished ? "INSPECTION" : isStarted ? "IN_PROGRESS" : "RELEASED";
  if (order.status === to) return;
  const verbs = {
    RELEASED: "製造開始前に戻しました",
    IN_PROGRESS: order.status === "INSPECTION" ? "製造中に戻しました" : "開始しました",
    INSPECTION: "最終検査待ちにしました",
  };
  await transitionProduction(tx, context, order, {
    from: ["RELEASED", "IN_PROGRESS", "INSPECTION"],
    to,
    invalid: "製造中の製造指示ではありません。",
    verb: verbs[to],
    data: { startedAt: to === "RELEASED" ? null : (order.startedAt ?? nowOf(context)) },
  });
}
