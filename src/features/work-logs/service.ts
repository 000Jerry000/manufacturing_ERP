import "server-only";
import { assertSelectableDefects } from "@/features/categories/service";
import { getWorkRates } from "@/features/cost-rates/queries";
import { workCostOf } from "@/features/cost-rates/rates";
import { fitsUnit } from "@/features/items/schema";
import {
  applyProgress,
  completeOperation as completeOperationIn,
  inputQuantityOf,
  loadProductionForUpdate,
} from "@/features/production/progress";
import { productionLabel } from "@/features/production/service";
import { getScheduler } from "@/features/schedules/queries";
import { minutesOutsideHours } from "@/features/schedules/schedule";
import { workLogInclude } from "@/features/work-logs/queries";
import { workLogColumns } from "@/features/work-logs/columns";
import {
  type CorrectWorkInput,
  type FinishWorkInput,
  WORK_TYPE_LABELS,
  type WorkLogInput,
} from "@/features/work-logs/schema";
import { assertWithinAttendance } from "@/features/attendance/work-time";
import { MAX_WORK_MINUTES, periodText, workTimesOf } from "@/features/work-logs/times";
import type { Prisma } from "@/generated/prisma/client";
import type { WorkType } from "@/generated/prisma/enums";
import { describe, diffDescriptions } from "@/lib/audit";
import { businessToday, formatDateTime, fromIsoDate, toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { assertStatus } from "@/server/approvals";
import { writeAudit } from "@/server/audit";
import { BusinessError, type ServiceContext, nowOf } from "@/server/context";
import { db, isUniqueViolation } from "@/server/db";
import { auditStatusChange } from "@/server/documents";
import { lockRow } from "@/server/locks";

/**
 * 作業実績。指示書 → 作業実績 → 社員の順にロックする。
 * 工程の良品数・不良数・状態は、必ず applyProgress を通して変える。
 * 部署と時間単価は、作業日の内容を実績に残し、あとで異動や単価の改定があっても変えない。
 */

/** ほかの社員の実績を扱えるのは、工程を管理する人だけ */
const canManageOthers = (context: ServiceContext) =>
  context.actor === null || context.actor.permissions.has("processes.edit");

async function resolveEmployee(tx: Prisma.TransactionClient, context: ServiceContext, employeeId: string | null) {
  const own = context.actor
    ? await tx.user.findUnique({ where: { id: context.actor.id }, select: { employeeId: true } })
    : null;
  const id = employeeId ?? own?.employeeId;
  if (!id) {
    throw new BusinessError(
      "ログイン中の利用者に社員がひも付いていないため、作業を記録できません。システム管理者に設定を依頼してください。",
    );
  }
  if (id !== own?.employeeId && !canManageOthers(context)) {
    const message = "ほかの社員の作業は登録できません。";
    throw new BusinessError(message, { employeeId: message });
  }
  const employee = await tx.employee.findUniqueOrThrow({ where: { id } });
  if (employee.retirementDate && employee.retirementDate < fromIsoDate(businessToday(nowOf(context)))) {
    const message = "在籍中の社員を選択してください。";
    throw new BusinessError(message, { employeeId: message });
  }
  return employee;
}

async function loadOperation(tx: Prisma.TransactionClient, operationId: string) {
  const found = await tx.productionOrderOperation.findUnique({ where: { id: operationId } });
  if (!found) throw new BusinessError("対象の工程が見つかりません。画面を再読み込みしてください。");
  const order = await loadProductionForUpdate(tx, found.productionOrderId);
  const operation = order.operations.find((row) => row.id === operationId)!;
  if (operation.isOutsourced) throw new BusinessError("外注する工程の実績は、入荷として登録してください。");
  assertStatus(
    order.status,
    ["RELEASED", "IN_PROGRESS", "INSPECTION"],
    "指示書を発行してから完成するまでの間だけ、作業を登録できます。",
  );
  return { order, operation };
}

/** 同じ人の時間が二重に記録されると、労務費も二重になる。作業中の記録とも重ならないようにする */
async function assertFreeTime(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  employee: { id: string; name: string },
  { startedAt, endedAt }: { startedAt: Date; endedAt: Date },
  exceptId?: string,
) {
  if (endedAt > nowOf(context)) {
    const message = "まだ終わっていない時刻は入力できません。";
    throw new BusinessError(message, { endTime: message });
  }
  await lockRow(tx, "employees", employee.id);
  const other = await tx.workLog.findFirst({
    where: {
      employeeId: employee.id,
      cancelledAt: null,
      id: { not: exceptId },
      startedAt: { lt: endedAt },
      // 「開始」と「終了」のボタンでは秒まで記録するため、同じ分の中で続く作業は重なりとみなさない
      OR: [{ endedAt: null }, { endedAt: { gte: new Date(startedAt.getTime() + 60_000) } }],
    },
    include: workLogInclude,
    orderBy: { startedAt: "asc" },
  });
  if (!other) return;
  const { process, productionOrder } = other.operation;
  const message = `${employee.name}さんの作業(${productionOrder.number} ${process.name} ${periodText(other)})と、時間が重なっています。`;
  throw new BusinessError(message, { startTime: message });
}

/** 指示書を発行した日から、今日までの作業だけを登録できる */
function assertWorkDate(context: ServiceContext, order: { releasedAt: Date | null }, workDate: string) {
  const message =
    workDate > businessToday(nowOf(context))
      ? "今日までの日付を入力してください。"
      : order.releasedAt && workDate < businessToday(order.releasedAt)
        ? "指示書を発行した日以降の日付を入力してください。"
        : null;
  if (message) throw new BusinessError(message, { workDate: message });
}

function assertUnit(unit: string, quantities: { goodQuantity: string; defectQuantity: string }) {
  for (const field of ["goodQuantity", "defectQuantity"] as const) {
    if (!fitsUnit(quantities[field], unit)) {
      const message = `${unit}単位の整数で入力してください`;
      throw new BusinessError(message, { [field]: message });
    }
  }
}

type WorkTimes = { workDate: Date; startedAt: Date | null; endedAt: Date | null; minutes: number };
type Rates = Awaited<ReturnType<typeof getWorkRates>>;

/** 作業時間のうち所定の勤務時間の外だった分と、それを含めた原価 */
async function costsOf(tx: Prisma.TransactionClient, employeeId: string, times: WorkTimes, rates: Rates) {
  const { startedAt, endedAt, minutes } = times;
  const date = toIsoDate(times.workDate);
  const overtimeMinutes =
    startedAt && endedAt
      ? minutesOutsideHours(date, (await getScheduler(tx, employeeId, date))(date), { startedAt, endedAt, minutes })
      : 0;
  return { overtimeMinutes, ...workCostOf({ minutes, overtimeMinutes }, rates) };
}

const ratesOf = (log: { laborRate: Prisma.Decimal; overheadRate: Prisma.Decimal; overtimePremium: Prisma.Decimal }) => ({
  laborRate: log.laborRate.toString(),
  overheadRate: log.overheadRate.toString(),
  overtimePremium: log.overtimePremium.toString(),
});

/**
 * 工程の実績に、標準時間を割り当て直す。加工は出来高に応じた時間、段取りは標準の段取り時間を実績の時間で分けた分とする。
 * 手直しは本来いらない作業のため、標準時間を 0 とする。検査は標準を決めていないため、能率に響かないように実績と同じとする。
 */
const assignStandardMinutes = (tx: Prisma.TransactionClient, operationId: string) => tx.$executeRaw`
  UPDATE work_logs w SET standard_minutes = s.minutes
  FROM (
    SELECT l.id, CASE WHEN l.cancelled_at IS NOT NULL OR l.minutes IS NULL THEN 0 ELSE ROUND(CASE l.work_type
      WHEN 'RUN' THEN o.run_minutes * (l.good_quantity + l.defect_quantity)
      WHEN 'SETUP' THEN o.setup_minutes * l.minutes
        / SUM(l.minutes) FILTER (WHERE l.cancelled_at IS NULL) OVER (PARTITION BY l.work_type)
      WHEN 'INSPECTION' THEN l.minutes
      ELSE 0 END, 1) END AS minutes
    FROM work_logs l JOIN production_order_operations o ON o.id = l.operation_id
    WHERE l.operation_id = ${operationId}::uuid
  ) s WHERE s.id = w.id AND s.minutes <> w.standard_minutes`;

const alreadyWorking = (name: string) =>
  new BusinessError(`${name}さんには、作業中の記録があります。先に終了してください。`);

/** 作業を始めた時刻を記録する */
export async function startWork(context: ServiceContext, input: { operationId: string; workType: WorkType }) {
  let name = "";
  return db
    .$transaction(async (tx) => {
      const { order, operation } = await loadOperation(tx, input.operationId);
      if (operation.status === "COMPLETED") throw new BusinessError("この工程は完了しています。");
      const employee = await resolveEmployee(tx, context, null);
      name = employee.name;
      await lockRow(tx, "employees", employee.id);
      const remaining = inputQuantityOf(order, operation.id)
        .sub(toDecimal(operation.goodQuantity))
        .sub(toDecimal(operation.defectQuantity));
      // 段取りは、前の工程から物が届く前に始められる
      if (input.workType === "RUN" && remaining.lte(0)) {
        throw new BusinessError("加工する物がまだ届いていません。前の工程の実績を確認してください。");
      }
      const running = await tx.workLog.findFirst({
        where: { employeeId: employee.id, minutes: null, cancelledAt: null },
      });
      if (running) throw alreadyWorking(employee.name);
      const now = nowOf(context);
      const today = businessToday(now);
      await assertWithinAttendance(tx, employee, { date: today, startedAt: now, endedAt: null });
      const log = await tx.workLog.create({
        data: {
          operationId: operation.id,
          employeeId: employee.id,
          departmentId: employee.departmentId,
          workType: input.workType,
          workDate: fromIsoDate(today),
          startedAt: now,
          ...(await getWorkRates(tx, today, { processId: operation.processId, employeeId: employee.id })),
          createdById: context.actor?.id,
          createdAt: context.now,
        },
      });
      await applyProgress(tx, context, order.id, {
        operationId: operation.id,
        good: 0,
        defect: 0,
        status: "IN_PROGRESS",
      });
      return { id: log.id, version: log.version };
    })
    .catch((error: unknown) => {
      // 2 つの画面から同時に始めた場合
      if (isUniqueViolation(error)) throw alreadyWorking(name);
      throw error;
    });
}

type WorkResult = Pick<
  WorkLogInput,
  "goodQuantity" | "defectQuantity" | "defectCategoryId" | "notes" | "complete"
>;

/** 時間と出来高を確定し、工程の進み具合と原価に反映する */
async function postResult(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  recorded: WorkTimes & Parameters<typeof ratesOf>[0] & { id: string; employeeId: string },
  { order, operation }: Awaited<ReturnType<typeof loadOperation>>,
  result: WorkResult,
) {
  assertUnit(order.item.unit, result);
  const defectCategoryId = result.defectQuantity === "0" ? null : result.defectCategoryId;
  await assertSelectableDefects(tx, [defectCategoryId], [], () => "defectCategoryId");
  const hasQuantity = result.goodQuantity !== "0" || result.defectQuantity !== "0";
  if (operation.status === "COMPLETED" && hasQuantity) {
    throw new BusinessError("完了した工程には、時間だけを追加できます。数量を直すときは、工程の完了を取り消してください。");
  }
  await tx.workLog.update({
    where: { id: recorded.id },
    data: {
      goodQuantity: result.goodQuantity,
      defectQuantity: result.defectQuantity,
      defectCategoryId,
      ...(await costsOf(tx, recorded.employeeId, recorded, ratesOf(recorded))),
      notes: result.notes,
      version: { increment: 1 },
    },
  });
  await assignStandardMinutes(tx, operation.id);
  const log = await tx.workLog.findUniqueOrThrow({ where: { id: recorded.id }, include: workLogInclude });
  await applyProgress(tx, context, order.id, {
    operationId: operation.id,
    good: result.goodQuantity,
    defect: result.defectQuantity,
    status: operation.status === "COMPLETED" ? "COMPLETED" : "IN_PROGRESS",
  });
  await writeAudit(tx, context, {
    action: "CREATE",
    entityType: "workLog",
    entityId: log.id,
    entityLabel: workLabel(log),
    summary: `作業実績「${workLabel(log)}」を登録しました`,
    changes: diffDescriptions({}, describe(workLogColumns(false), log)),
  });
  if (result.complete) await completeAndAudit(tx, context, order.id, operation.id);
}

const workLabel = (log: {
  employee: { name: string };
  operation: { process: { name: string }; productionOrder: { number: string } };
}) => `${log.operation.productionOrder.number} ${log.operation.process.name} ${log.employee.name}`;

export async function finishWork(context: ServiceContext, input: FinishWorkInput) {
  await db.$transaction(async (tx) => {
    const found = await tx.workLog.findUnique({ where: { id: input.id } });
    if (!found) throw new BusinessError("対象の作業が見つかりません。");
    const target = await loadOperation(tx, found.operationId);
    await lockRow(tx, "work_logs", input.id, input.version);
    const log = await tx.workLog.findUniqueOrThrow({ where: { id: input.id } });
    if (log.minutes !== null || log.cancelledAt || !log.startedAt) throw new BusinessError("この作業は、既に終了しています。");
    await resolveEmployee(tx, context, log.employeeId);

    const now = nowOf(context);
    const elapsed = Math.round((now.getTime() - log.startedAt.getTime()) / 60_000);
    if (elapsed > MAX_WORK_MINUTES) {
      throw new BusinessError(
        `開始(${formatDateTime(log.startedAt)})から${MAX_WORK_MINUTES / 60}時間を超えています。この記録を取り消して、正しい時間を手入力してください。`,
      );
    }
    const minutes = Math.max(elapsed, 1) - input.breakMinutes;
    if (minutes < 1) {
      const message = `開始してからの時間(${elapsed}分)より短くしてください`;
      throw new BusinessError(message, { breakMinutes: message });
    }
    const finished = await tx.workLog.update({
      where: { id: log.id },
      data: { endedAt: now, breakMinutes: input.breakMinutes, minutes },
    });
    await postResult(tx, context, { ...finished, minutes }, target, input);
  });
}

/** 終わった作業を、時間を入力して登録する */
export async function recordWork(context: ServiceContext, input: WorkLogInput) {
  return db.$transaction(async (tx) => {
    const target = await loadOperation(tx, input.operationId);
    const { order, operation } = target;
    assertWorkDate(context, order, input.workDate);
    const employee = await resolveEmployee(tx, context, input.employeeId);
    const { startedAt, endedAt, minutes } = workTimesOf(input);
    await assertFreeTime(tx, context, employee, { startedAt, endedAt });
    await assertWithinAttendance(tx, employee, { date: input.workDate, startedAt, endedAt });
    const log = await tx.workLog.create({
      data: {
        operationId: operation.id,
        employeeId: employee.id,
        departmentId: employee.departmentId,
        workType: input.workType,
        workDate: fromIsoDate(input.workDate),
        startedAt,
        endedAt,
        breakMinutes: input.breakMinutes,
        minutes,
        ...(await getWorkRates(tx, input.workDate, { processId: operation.processId, employeeId: employee.id })),
        createdById: context.actor?.id,
        createdAt: context.now,
      },
    });
    await postResult(tx, context, { ...log, minutes }, target, input);
    return { id: log.id, productionOrderId: order.id };
  });
}

/**
 * 登録した実績を訂正する。工程の数量・時刻・原価を計算し直し、変更の前後と理由を監査ログに残す。
 * 完了した工程では、届いた数をすべて処理した状態を保つため、良品と不良の振り分けだけを変えられる。
 */
export async function updateWork(
  context: ServiceContext,
  target: { id: string; version: number },
  { reason, ...input }: CorrectWorkInput,
) {
  await db.$transaction(async (tx) => {
    const found = await tx.workLog.findUnique({ where: { id: target.id } });
    if (!found) throw new BusinessError("対象の作業が見つかりません。");
    const { order, operation } = await loadOperation(tx, found.operationId);
    await lockRow(tx, "work_logs", target.id, target.version);
    const before = await tx.workLog.findUniqueOrThrow({ where: { id: target.id }, include: workLogInclude });
    if (before.cancelledAt) throw new BusinessError("取り消した作業は訂正できません。");
    if (before.minutes === null) throw new BusinessError("作業中の記録は訂正できません。先に終了してください。");
    if (!canManageOthers(context)) await resolveEmployee(tx, context, before.employeeId);
    const employee =
      input.employeeId === before.employeeId ? before.employee : await resolveEmployee(tx, context, input.employeeId);
    assertWorkDate(context, order, input.workDate);
    assertUnit(order.item.unit, input);
    const { startedAt, endedAt, minutes } = workTimesOf(input);
    await assertFreeTime(tx, context, employee, { startedAt, endedAt }, before.id);
    await assertWithinAttendance(tx, employee, { date: input.workDate, startedAt, endedAt });

    const good = toDecimal(input.goodQuantity).sub(toDecimal(before.goodQuantity));
    const defect = toDecimal(input.defectQuantity).sub(toDecimal(before.defectQuantity));
    if (operation.status === "COMPLETED" && !(good.isZero() && defect.isZero())) {
      if (!good.add(defect).isZero()) {
        throw new BusinessError(
          "完了した工程では、良品と不良の合計を変えられません。合計を直すときは、先に工程の完了を取り消してください。",
        );
      }
      await assertNoFinalInspection(tx, order.id);
    }
    const defectCategoryId = input.defectQuantity === "0" ? null : input.defectCategoryId;
    await assertSelectableDefects(tx, [defectCategoryId], [before.defectCategoryId], () => "defectCategoryId");
    const workDate = fromIsoDate(input.workDate);
    // 単価は登録したときのものを使い、人か作業日を直した場合だけ、その人とその日の単価にする
    const isSameWork = employee.id === before.employeeId && workDate.getTime() === before.workDate.getTime();
    const rates = isSameWork
      ? ratesOf(before)
      : await getWorkRates(tx, input.workDate, { processId: operation.processId, employeeId: employee.id });
    const { departmentId } =
      employee.id === before.employeeId
        ? before
        : await tx.employee.findUniqueOrThrow({ where: { id: employee.id }, select: { departmentId: true } });
    await tx.workLog.update({
      where: { id: before.id },
      data: {
        employeeId: employee.id,
        departmentId,
        workType: input.workType,
        workDate,
        startedAt,
        endedAt,
        breakMinutes: input.breakMinutes,
        minutes,
        goodQuantity: input.goodQuantity,
        defectQuantity: input.defectQuantity,
        defectCategoryId,
        ...rates,
        ...(await costsOf(tx, employee.id, { workDate, startedAt, endedAt, minutes }, rates)),
        notes: input.notes,
        version: { increment: 1 },
      },
    });
    await assignStandardMinutes(tx, operation.id);
    const after = await tx.workLog.findUniqueOrThrow({ where: { id: before.id }, include: workLogInclude });
    const columns = workLogColumns(false);
    const changes = diffDescriptions(describe(columns, before), describe(columns, after));
    if (Object.keys(changes).length === 0) throw new BusinessError("変更した項目がありません。");
    await applyProgress(tx, context, order.id, { operationId: operation.id, good, defect });
    await writeAudit(tx, context, {
      action: "UPDATE",
      entityType: "workLog",
      entityId: after.id,
      entityLabel: workLabel(after),
      summary: `作業実績「${workLabel(after)}」を訂正しました`,
      changes: { ...changes, 訂正の理由: { before: "", after: reason } },
    });
  });
}

/** 最終検査の検査数は、最後の工程の良品数で決まるため、登録したあとに数量を変えない */
async function assertNoFinalInspection(tx: Prisma.TransactionClient, productionOrderId: string) {
  const inspection = await tx.inspection.findFirst({
    where: { productionOrderId, type: "FINAL", status: { not: "CANCELLED" } },
  });
  if (inspection) {
    throw new BusinessError(
      `最終検査「${inspection.number}」を登録しているため、数量を変更できません。先に検査を取り消してください。`,
    );
  }
}

/** 登録を取り消し、工程の数量と原価から除く */
export async function cancelWork(context: ServiceContext, target: { id: string; version: number }, reason: string) {
  await db.$transaction(async (tx) => {
    const found = await tx.workLog.findUnique({ where: { id: target.id } });
    if (!found) throw new BusinessError("対象の作業が見つかりません。");
    const { order, operation } = await loadOperation(tx, found.operationId);
    await lockRow(tx, "work_logs", target.id, target.version);
    const log = await tx.workLog.findUniqueOrThrow({ where: { id: target.id }, include: workLogInclude });
    if (log.cancelledAt) throw new BusinessError("この作業は、既に取り消しています。");
    if (!canManageOthers(context)) await resolveEmployee(tx, context, log.employeeId);

    await tx.workLog.update({
      where: { id: log.id },
      data: {
        cancelledAt: nowOf(context),
        cancelledById: context.actor?.id ?? null,
        cancelReason: reason,
        version: { increment: 1 },
      },
    });
    await assignStandardMinutes(tx, operation.id);
    const hadQuantity = !log.goodQuantity.isZero() || !log.defectQuantity.isZero();
    const others = await tx.workLog.count({ where: { operationId: operation.id, cancelledAt: null } });
    await applyProgress(tx, context, order.id, {
      operationId: operation.id,
      good: log.goodQuantity.neg(),
      defect: log.defectQuantity.neg(),
      // 時間だけの実績を取り消しても、完了した工程は完了のままにする
      status: operation.status === "COMPLETED" && !hadQuantity ? "COMPLETED" : others > 0 ? "IN_PROGRESS" : "PENDING",
    });
    await auditStatusChange(tx, context, {
      entityType: "workLog",
      entityId: log.id,
      label: workLabel(log),
      summary: `作業実績「${workLabel(log)}」(${toIsoDate(log.workDate)} ${WORK_TYPE_LABELS[log.workType]})を取り消しました`,
      before: log.minutes === null ? "作業中" : "登録済",
      after: "取消",
      details: { 取消理由: reason },
    });
  });
}

async function auditOperation(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  productionOrderId: string,
  operationId: string,
  change: { before: string; after: string; verb: string },
) {
  const order = await loadProductionForUpdate(tx, productionOrderId);
  const { process } = order.operations.find((row) => row.id === operationId)!;
  await auditStatusChange(tx, context, {
    entityType: "productionOrder",
    entityId: order.id,
    label: productionLabel(order),
    summary: `指示書「${productionLabel(order)}」の工程「${process.name}」を${change.verb}`,
    before: change.before,
    after: change.after,
  });
}

async function completeAndAudit(
  tx: Prisma.TransactionClient,
  context: ServiceContext,
  productionOrderId: string,
  operationId: string,
) {
  await completeOperationIn(tx, context, productionOrderId, operationId);
  await auditOperation(tx, context, productionOrderId, operationId, {
    before: "作業中",
    after: "完了",
    verb: "完了にしました",
  });
}

/** 工程の完了と、その取消を行えるのは、工程を管理する人と、その工程で作業した人だけ */
async function assertWorkedOn(tx: Prisma.TransactionClient, context: ServiceContext, operationId: string) {
  if (canManageOthers(context)) return;
  const own = await tx.user.findUnique({ where: { id: context.actor!.id }, select: { employeeId: true } });
  const worked =
    own?.employeeId &&
    (await tx.workLog.findFirst({ where: { operationId, employeeId: own.employeeId, cancelledAt: null } }));
  if (!worked) {
    throw new BusinessError("この工程で作業した人か、工程を管理する人だけが、完了にしたり完了を取り消したりできます。");
  }
}

export async function completeOperation(context: ServiceContext, { id }: { id: string }) {
  await db.$transaction(async (tx) => {
    const { order, operation } = await loadOperation(tx, id);
    await assertWorkedOn(tx, context, operation.id);
    if (operation.status === "COMPLETED") throw new BusinessError("この工程は、既に完了しています。");
    await completeAndAudit(tx, context, order.id, operation.id);
  });
}

export async function reopenOperation(context: ServiceContext, { id }: { id: string }) {
  await db.$transaction(async (tx) => {
    const { order, operation } = await loadOperation(tx, id);
    await assertWorkedOn(tx, context, operation.id);
    assertStatus(operation.status, ["COMPLETED"], "完了した工程だけ、完了を取り消せます。");
    await applyProgress(tx, context, order.id, {
      operationId: operation.id,
      good: 0,
      defect: 0,
      status: "IN_PROGRESS",
    });
    await auditOperation(tx, context, order.id, operation.id, {
      before: "完了",
      after: "作業中",
      verb: "作業中に戻しました",
    });
  });
}
