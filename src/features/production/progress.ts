import "server-only";
import { notify } from "@/features/notifications/service";
import { completeProduction, skipsInspection } from "@/features/production/completion";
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
 * - 指示書の状態は、工程の状態から決める
 */

const operationsInclude = {
  item: { select: { name: true, unit: true } },
  materials: { select: { issuedQuantity: true } },
  operations: { orderBy: { sequence: "asc" }, include: { process: { select: { name: true } } } },
} satisfies Prisma.ProductionOrderInclude;

type Order = Prisma.ProductionOrderGetPayload<{ include: typeof operationsInclude }>;

/** 指示書の行をロックして、最新の工程を読み込む */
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
    `指示書「${productionLabel(order)}」は、製造中ではありません。`,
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
    throw new BusinessError(
      `工程「${operation.process.name}」の${good.isNegative() ? "良品数" : "不良数"}が0を下回るため、この操作は行えません。工程内検査で不良にした分がある場合は、先に検査を取り消してください。`,
    );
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
  if (operation.status === "COMPLETED" && status !== "COMPLETED" && next?.status === "COMPLETED") {
    throw new BusinessError(
      `次の工程「${next.process.name}」が完了しているため、工程「${operation.process.name}」の完了を取り消せません。先に次の工程の完了を取り消してください。`,
    );
  }
  const now = nowOf(context);
  const times = await workTimes(tx, operation.id);
  await tx.productionOrderOperation.update({
    where: { id: operation.id },
    data: {
      goodQuantity: good.toString(),
      defectQuantity: defect.toString(),
      status,
      startedAt: status === "PENDING" ? null : (times.startedAt ?? operation.startedAt ?? now),
      completedAt: status === "COMPLETED" ? (times.endedAt ?? operation.completedAt ?? now) : null,
    },
  });
  await refreshProductionStatus(tx, context, productionOrderId);
}

/**
 * 工程の開始と終了は、作業実績の最初の開始と最後の終了とする。あとから入力した実績でも、実際の時刻になる。
 * 外注の工程には作業実績がないため、どちらも null になる。
 */
async function workTimes(tx: Prisma.TransactionClient, operationId: string) {
  const { _min, _max } = await tx.workLog.aggregate({
    where: { operationId, cancelledAt: null },
    _min: { startedAt: true },
    _max: { endedAt: true },
  });
  return { startedAt: _min.startedAt, endedAt: _max.endedAt };
}

/** 最初に始めた工程の開始時刻 */
const firstStart = (order: Order) =>
  order.operations
    .flatMap((row) => row.startedAt ?? [])
    .toSorted((a, b) => a.getTime() - b.getTime())[0];

/** 工程と出庫の状態に合わせて、指示書の状態を進める、または戻す */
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
  if (order.status === "INSPECTION") {
    const inspection = await tx.inspection.findFirst({
      where: { productionOrderId, type: "FINAL", status: { not: "CANCELLED" } },
    });
    if (inspection) {
      throw new BusinessError(
        `最終検査「${inspection.number}」を登録しているため、工程の実績を変更できません。先に検査を取り消してください。`,
      );
    }
  }
  const startedAt = to === "RELEASED" ? null : (order.startedAt ?? firstStart(order) ?? nowOf(context));
  // 最終検査を省く進め方では、最後の工程の完了と同時に完成にする
  if (to === "INSPECTION" && (await skipsInspection(tx, order))) {
    await completeProduction(tx, context, {
      productionOrderId,
      passed: order.operations.at(-1)!.goodQuantity,
      startedAt: startedAt ?? undefined,
    });
    return;
  }
  const verbs = {
    RELEASED: "製造開始前に戻しました",
    IN_PROGRESS: order.status === "INSPECTION" ? "製造中に戻しました" : "開始しました",
    INSPECTION: "最終検査待ちにしました",
  };
  await transitionProduction(tx, context, order, {
    from: ["RELEASED", "IN_PROGRESS", "INSPECTION"],
    to,
    invalid: "製造中の指示書ではありません。",
    verb: verbs[to],
    data: { startedAt },
  });
  if (to === "INSPECTION" && order.createdById && order.createdById !== context.actor?.id) {
    await notify(tx, context, [order.createdById], {
      category: "PRODUCTION",
      title: "すべての工程が完了しました",
      body: `${productionLabel(order)} は最終検査待ちです。`,
      href: `/production-orders/${order.id}`,
    });
  }
}

/** 社内の工程を完了にする。前の工程から届いた数を、すべて良品か不良に分けてから行う */
export async function completeOperation(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  productionOrderId: string,
  operationId: string,
) {
  const order = await loadProductionForUpdate(tx, productionOrderId);
  const index = order.operations.findIndex((row) => row.id === operationId);
  const operation = order.operations[index];
  if (!operation || operation.isOutsourced) {
    throw new BusinessError("外注する工程は、入荷を登録すると完了します。");
  }
  if (operation.status === "COMPLETED") return;
  const { name } = operation.process;
  const previous = order.operations[index - 1];
  if (previous && previous.status !== "COMPLETED") {
    throw new BusinessError(`前の工程「${previous.process.name}」が完了していないため、「${name}」を完了にできません。`);
  }
  const remaining = inputQuantityOf(order, operationId)
    .sub(toDecimal(operation.goodQuantity))
    .sub(toDecimal(operation.defectQuantity));
  if (remaining.gt(0)) {
    throw new BusinessError(
      `工程「${name}」には、良品にも不良にもなっていない分が${formatDecimal(remaining)}${order.item.unit}あります。実績を登録してから完了にしてください。`,
    );
  }
  const running = await tx.workLog.findFirst({
    where: { operationId, minutes: null, cancelledAt: null },
    include: { employee: { select: { name: true } } },
  });
  if (running) throw new BusinessError(`${running.employee.name}さんが作業中のため、「${name}」を完了にできません。`);
  await applyProgress(tx, context, productionOrderId, { operationId, good: 0, defect: 0, status: "COMPLETED" });
}
