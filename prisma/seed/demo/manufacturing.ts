import { getPositions } from "@/features/inventory/positions";
import * as inspections from "@/features/inspections/service";
import { materialMovementSchema } from "@/features/production/material-schema";
import { moveMaterials } from "@/features/production/materials";
import { assignmentSchema, productionPlanSchema } from "@/features/production/schema";
import * as production from "@/features/production/service";
import { updateBom } from "@/features/products/bom-service";
import { getBomOn, getCurrentRouting } from "@/features/products/queries";
import { updateRouting } from "@/features/products/routing-service";
import { bomSchema, routingSchema } from "@/features/products/schema";
import { type WorkLogFormValues, correctWorkSchema, workLogSchema } from "@/features/work-logs/schema";
import { recordWork, updateWork } from "@/features/work-logs/service";
import type { Item, Prisma, ProductionOrder, ProductionOrderOperation, WorkType } from "@/generated/prisma/client";
import { fromIsoDate, startOfBusinessDay, toIsoDate } from "@/lib/format";
import { timeOn } from "@/lib/work-calendar";
import { db } from "@/server/db";
import type { Quality } from "./quality";
import { DELAYED } from "./scenario";
import { Shift, clockText } from "./shift";
import type { Staff } from "./staff";
import type { Day } from "./world";

/** 工程ごとの担当者。先に書いた人から仕事を割り当てる */
export const WORKERS: Record<string, string[]> = {
  OP010: ["E0013", "E0005"],
  OP020: ["E0005", "E0013", "E0015"],
  OP030: ["E0014", "E0015"],
  OP035: ["E0015", "E0014"],
  OP040: ["E0016", "E0013"],
  OP045: ["E0013"],
  OP070: ["E0017", "E0016", "E0013", "E0015"],
  OP080: ["E0017", "E0013", "E0016"],
  OP090: ["E0019", "E0017"],
  OP100: ["E0020", "E0017"],
};
/** ログインして自分で実績を入力する作業者 */
export const WORKER_WITH_ACCOUNT = "E0005";
/** 機械加工の段取りのうち、続けて加工する前に、初品の寸法を測る時間(分) */
const FIRST_PIECE_MINUTES: Record<string, number> = { OP020: 10, OP030: 15, OP040: 8 };
/** 最後の工程の時間のうち、できあがった品物を自分で検査する割合 */
const CHECK_RATE = 0.3;
/** 残業しない日に、終業のどれだけ前に作業を終えるか(分)。残りは片付けなど */
const CLOSING_MINUTES = { FULL_TIME: 35, PART_TIME: 15 };
/** 終業のあと、この時間(分)より長く残った日は、残業して作業を続けている */
const OVERTIME_FROM = 30;
/** 先に出庫せず、完成のときに使った数を登録する部材 */
const USED_AT_COMPLETION = "M00040";

type Assignable = Pick<
  ProductionOrder,
  "id" | "version" | "departmentId" | "managerId" | "priority" | "notes"
> & { operations: Pick<ProductionOrderOperation, "id" | "assigneeId" | "notes">[] };
type MaterialLine = Prisma.ProductionOrderMaterialGetPayload<{ include: { item: true } }>;
const isIssuedFirst = (line: MaterialLine) => line.item.code !== USED_AT_COMPLETION;

/** 完成の登録を待つ指示書を、1 件残しておく期間(稼働日) */
const KEEP_WAITING_DAYS = 10;

const DEFECTS = ["DIMENSION", "DIMENSION", "APPEARANCE", "PROCESSING", "MATERIAL"] as const;

/** 生産管理と製造現場の 1 日 */
export class Factory {
  constructor(
    private readonly staff: Staff,
    private readonly quality: Quality,
  ) {}

  /** 作業者ごとの、残った空き時間を返す */
  async run(day: Day) {
    // 最後の 2 日は完成を登録せず、昨日は部材を出庫しなかったことにして、デモで試せる仕事を残す
    await this.reviseMasters(day);
    await this.quality.inspectProducts(day);
    if (day.daysAgo > 2) await this.complete(day);
    await this.planSalesOrders(day);
    await this.replenish(day);
    await this.release(day);
    return this.work(day, day.daysAgo > 1 ? await this.issueMaterials(day) : new Map());
  }

  private async createPlan(
    day: Day,
    input: { item: Pick<Item, "id">; quantity: number; dueDate: string; salesOrderLineId?: string },
  ) {
    // 材料がそろう日を見込んで、早くても 3 稼働日後に始める
    const earliest = day.shift(3);
    const dueDate = input.dueDate > day.shift(1) ? input.dueDate : day.shift(1);
    const { category } = await db.product.findUniqueOrThrow({
      where: { itemId: input.item.id },
      include: { category: true },
    });
    const manager = day.world.employees.get(["JIG", "UNIT"].includes(category.code) ? "E0013" : "E0014")!;
    const plan = (schedule: "BACKWARD" | "FORWARD") =>
      productionPlanSchema.parse({
        itemId: input.item.id,
        salesOrderLineId: input.salesOrderLineId ?? "",
        quantity: String(input.quantity),
        dueDate,
        schedule,
        // 検査と承認にかかる日数を残して、工程の予定を組む
        baseDate: schedule === "BACKWARD" ? day.world.calendar.shift(dueDate, -3) : earliest,
        priority: schedule === "BACKWARD" ? "NORMAL" : "HIGH",
        departmentId: manager.departmentId,
        managerId: manager.id,
        notes: "",
      });
    const { operations } = await production.previewProductionPlan(day.as("production"), plan("BACKWARD"));
    const isInTime = operations[0]!.start >= earliest;
    const { id } = await production.createProductionOrder(
      day.as("production"),
      plan(isInTime ? "BACKWARD" : "FORWARD"),
    );
    await this.assignFirst(day, id);
  }

  /** 初めて作る製品では、工程ごとの作業者を決める。2 回目からは、前回の担当者を引き継ぐ */
  private async assignFirst(day: Day, id: string) {
    const order = await db.productionOrder.findUniqueOrThrow({
      where: { id },
      include: { operations: { orderBy: { sequence: "asc" }, include: { process: true } } },
    });
    if (order.operations.some((row) => row.assigneeId)) return;
    await this.assign(day, order, {
      operations: order.operations.map((row) => ({
        ...row,
        assigneeId: row.isOutsourced ? null : day.world.employees.get(WORKERS[row.process.code]![0]!)!.id,
      })),
    });
  }

  /** 担当、優先度、注意点のうち、changes に書いたものだけを変える */
  private async assign(day: Day, order: Assignable, changes: Partial<Assignable>) {
    const { departmentId, managerId, priority, notes, operations } = { ...order, ...changes };
    await production.assignProductionOrder(
      day.as("production"),
      order,
      assignmentSchema.parse({
        departmentId,
        managerId,
        priority,
        notes,
        operations: operations.map((row) => ({ operationId: row.id, assigneeId: row.assigneeId ?? "", notes: row.notes })),
      }),
    );
  }

  /** 前の日までに確定した受注を手配する。在庫で足りるものは、在庫から出荷する */
  private async planSalesOrders(day: Day) {
    const lines = await db.salesOrderLine.findMany({
      where: {
        fromStock: false,
        salesOrder: {
          status: "CONFIRMED",
          linksInventory: true,
          confirmedAt: { lt: startOfBusinessDay(day.date) },
        },
      },
      include: { item: true, productionOrders: { where: { status: { not: "CANCELLED" } } } },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    });
    for (const line of lines) {
      const secured = line.productionOrders.reduce(
        (total, row) => total + (row.status === "COMPLETED" ? row.completedQuantity : row.quantity).toNumber(),
        0,
      );
      const shortage = line.quantity.toNumber() - secured;
      if (shortage <= 0 || line.shippedQuantity.gte(line.quantity)) continue;
      const [position] = await getPositions(db, { itemIds: [line.itemId] });
      if (position!.available.gte(shortage)) {
        // 不良で足りなくなった分は、余裕のある在庫で補う
        if (line.productionOrders.length === 0) await production.setLineFromStock(day.as("production"), line.id, true);
        continue;
      }
      await this.createPlan(day, {
        item: line.item,
        salesOrderLineId: line.id,
        // 不良が出ることを見込んで、少し多めに作る
        quantity: shortage + (shortage >= 30 ? Math.ceil(shortage * 0.03) : 0),
        dueDate: day.world.calendar.shift(toIsoDate(line.dueDate), -2),
      });
    }
  }

  /** 半製品と、在庫を持つ製品の補充 */
  private async replenish(day: Day) {
    const positions = await getPositions(db, { type: "PRODUCT" });
    for (const row of positions.filter((item) => item.shortage.gt(0))) {
      const lot = row.safetyStock.toNumber();
      await this.createPlan(day, {
        item: { id: row.itemId },
        quantity: Math.ceil((row.shortage.toNumber() + lot) / 10) * 10,
        dueDate: row.needDate ? day.world.calendar.shift(toIsoDate(row.needDate), -1) : day.shift(row.leadTimeDays + 4),
      });
    }
  }

  private async release(day: Day) {
    const rows = await db.productionOrder.findMany({
      where: { status: "PLANNED", linksInventory: true, plannedStart: { lte: fromIsoDate(day.shift(6)) } },
      orderBy: { number: "asc" },
    });
    for (const row of rows) await production.releaseProductionOrder(day.as("production"), row);
  }

  /** まだ出庫していない部材と、倉庫に足りるかどうか */
  private async remainingMaterials(day: Day, lines: MaterialLine[]) {
    const waiting = lines.filter((line) => line.issuedQuantity.lt(line.requiredQuantity));
    const balances = await db.stockBalance.findMany({ where: { itemId: { in: waiting.map((line) => line.itemId) } } });
    return waiting.map((line) => {
      const warehouseId = day.world.warehouseId(line.item.type);
      const quantity = line.requiredQuantity.sub(line.issuedQuantity);
      const onHand = balances.find((row) => row.itemId === line.itemId && row.warehouseId === warehouseId)?.quantity;
      return {
        materialId: line.id,
        warehouseId,
        issued: line.issuedQuantity.toString(),
        quantity: quantity.toString(),
        isEnough: !!onHand?.gte(quantity),
      };
    });
  }

  /** 部材がすべてそろった指示書から、予定より少し早めに出庫する。出庫した時刻を返す */
  private async issueMaterials(day: Day) {
    const issuedAt = new Map<string, Date | undefined>();
    const rows = await db.productionOrder.findMany({
      where: {
        status: { in: ["RELEASED", "IN_PROGRESS"] },
        linksInventory: true,
        plannedStart: { lte: fromIsoDate(day.shift(5)) },
      },
      include: { materials: { include: { item: true }, orderBy: { lineNumber: "asc" } } },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    });
    for (const order of rows) {
      const lines = await this.remainingMaterials(day, order.materials.filter(isIssuedFirst));
      if (lines.length === 0 || lines.some((line) => !line.isEnough)) continue;
      const context = day.as("warehouse");
      await moveMaterials(
        context,
        materialMovementSchema.parse({ productionOrderId: order.id, direction: "ISSUE", movedOn: day.date, lines }),
      );
      issuedAt.set(order.id, context.now);
    }
    return issuedAt;
  }

  /** 出勤した時刻から始まる、作業者ごとの 1 日 */
  private shiftsOf(day: Day) {
    const shifts = new Map<string, Shift>();
    for (const code of new Set(Object.values(WORKERS).flat())) {
      const presence = this.staff.presenceOn(code, day.date);
      if (!presence) {
        shifts.set(code, new Shift(0, 0));
        continue;
      }
      const [startsAt, endsAt, clockIn, clockOut] = [
        presence.startsAt,
        presence.endsAt,
        presence.clockInAt,
        presence.clockOutAt,
      ].map((value) => day.minuteOf(value)) as [number, number, number, number];
      // 朝礼と準備をしてから、作業を始める
      const start = Math.max(startsAt, clockIn) + 5;
      const closing = endsAt - CLOSING_MINUTES[this.staff.isPartTime(code) ? "PART_TIME" : "FULL_TIME"];
      shifts.set(code, new Shift(start, clockOut >= endsAt + OVERTIME_FROM ? clockOut - 15 : Math.min(closing, clockOut - 10)));
    }
    return shifts;
  }

  /** 納期の近い指示書から、1 日に 1 工程ずつ進める。手が空いていれば、予定より早く始める */
  private async work(day: Day, issuedAt: Map<string, Date | undefined>) {
    const { random } = day.world;
    const shifts = this.shiftsOf(day);
    const orders = await db.productionOrder.findMany({
      where: { status: { in: ["RELEASED", "IN_PROGRESS"] }, linksInventory: true },
      include: {
        materials: { include: { item: true } },
        operations: { orderBy: { sequence: "asc" }, include: { process: true } },
        salesOrderLine: { include: { salesOrder: true } },
      },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    });
    const steps = await db.routingStep.findMany({
      where: { routingId: { in: orders.flatMap((row) => row.routingId ?? []) } },
    });

    for (const order of orders) {
      if (order.materials.some((line) => isIssuedFirst(line) && line.issuedQuantity.lt(line.requiredQuantity))) continue;
      const index = order.operations.findIndex((row) => row.status !== "COMPLETED");
      const operation = order.operations[index];
      if (!operation || operation.isOutsourced) continue;
      if (order.salesOrderLine?.salesOrder.subject === DELAYED.subject && operation.process.code === DELAYED.process) {
        if (order.priority !== "URGENT") await this.assign(day, order, { priority: "URGENT", notes: DELAYED.notes });
        continue;
      }
      const step = steps.find((row) => row.routingId === order.routingId && row.sequence === operation.sequence)!;
      const previous = order.operations[index - 1];
      let remaining = (previous?.goodQuantity ?? order.quantity)
        .sub(operation.goodQuantity)
        .sub(operation.defectQuantity)
        .toNumber();
      let needsSetup = operation.status === "PENDING" && step.setupMinutes.gt(0);
      // 部材の出庫と、前の工程が終わるのを待つ
      let earliest = Math.max(day.minuteOf(issuedAt.get(order.id)), day.minuteOf(previous?.completedAt));

      for (const code of WORKERS[operation.process.code] ?? []) {
        const shift = shifts.get(code)!;
        if (remaining <= 0 || shift.free(earliest) < 40) continue;
        const log = async (workType: WorkType, minutes: number, good: number, defect: number, isLast: boolean) => {
          const times = shift.take(minutes, earliest);
          await this.record(day, code, {
            operationId: operation.id,
            workDate: day.date,
            workType,
            startTime: clockText(times.start),
            endTime: clockText(times.end),
            breakMinutes: String(times.breakMinutes),
            goodQuantity: String(good),
            defectQuantity: String(defect),
            defectCategoryId: defect > 0 ? day.world.defectId(random.pick(DEFECTS)) : "",
            notes: "",
            complete: isLast ? "YES" : "NO",
          });
          return times.end;
        };
        if (needsSetup) {
          const planned = Math.max(1, Math.round(step.setupMinutes.toNumber() * random.between(0.9, 1.3)));
          // 早く退勤する日は、残りの時間で段取りを終える
          const minutes = Math.min(planned, shift.free(earliest));
          const firstPiece = FIRST_PIECE_MINUTES[operation.process.code] ?? 0;
          // 手伝う人も、段取りが終わってから加工を始める
          if (minutes > firstPiece) {
            earliest = await log("SETUP", minutes - firstPiece, 0, 0, false);
            if (firstPiece) earliest = await log("INSPECTION", firstPiece, 0, 0, false);
          } else {
            earliest = await log("SETUP", minutes, 0, 0, false);
          }
          needsSetup = false;
        }
        const pace = step.runMinutes.toNumber() * random.between(0.92, 1.12);
        const count = Math.min(remaining, Math.floor(shift.free(earliest) / pace));
        if (count < 1) continue;
        const defect = count >= 20 && random.chance(0.14) ? Math.max(1, Math.round(count * random.between(0.005, 0.025))) : 0;
        remaining -= count;
        const minutes = Math.max(1, Math.round(count * pace));
        // 寸法やバリを直せば使えるものは、続けて手直しする
        const rework = count >= 30 && random.chance(0.12) ? Math.round(count * random.between(0.03, 0.06)) : 0;
        const reworkMinutes = Math.max(10, Math.round(rework * pace * 0.7));
        const canRework = rework > 0 && shift.free(earliest) >= minutes + reworkMinutes;
        const good = count - defect;
        const isInspection = operation.process.code === "OP090";
        const isLastOperation = index === order.operations.length - 1;
        const check = remaining === 0 && isLastOperation && !isInspection && !canRework ? Math.round(minutes * CHECK_RATE) : 0;
        const isDone = remaining === 0 && check === 0;
        await log(isInspection ? "INSPECTION" : "RUN", minutes - check, canRework ? good - rework : good, defect, isDone && !canRework);
        if (canRework) await log("REWORK", reworkMinutes, rework, 0, isDone);
        if (check > 0) await log("INSPECTION", check, 0, 0, true);
      }
    }
    return shifts;
  }

  /** 作業が終わったときに登録する。昼休みの引き忘れに、あとから気付いて訂正することもある */
  private async record(day: Day, code: string, input: Omit<WorkLogFormValues, "employeeId">) {
    const isOwn = code === WORKER_WITH_ACCOUNT;
    const account = isOwn ? "worker" : "production";
    const employeeId = day.world.employees.get(code)!.id;
    const endMinute = day.minuteOf(timeOn(day.date, input.endTime));
    const hasMistake = input.breakMinutes !== "0" && day.world.random.chance(0.05);
    const { id } = await recordWork(
      day.at(account, endMinute + 2),
      workLogSchema.parse({
        ...input,
        employeeId: isOwn ? "" : employeeId,
        breakMinutes: hasMistake ? "0" : input.breakMinutes,
      }),
    );
    if (!hasMistake) return;
    const { version } = await db.workLog.findUniqueOrThrow({ where: { id } });
    await updateWork(
      day.at(account, endMinute + 12),
      { id, version },
      correctWorkSchema.parse({ ...input, employeeId, reason: "昼休みの時間を引いていなかったため" }),
    );
  }

  /**
   * 検査に合格した指示書を完成にする。梱包に使ったトレーは、このときに消費する。
   * 最後の数日は、納期に余裕のある 1 件を残し、デモで完成の登録を試せるようにする。
   */
  private async complete(day: Day) {
    const rows = await db.inspection.findMany({
      where: { status: "PENDING", type: "FINAL" },
      include: { productionOrder: { include: { materials: { include: { item: true } } } } },
      orderBy: { number: "asc" },
    });
    const kept = rows
      .filter((row) => row.productionOrder!.salesOrderLineId && toIsoDate(row.productionOrder!.dueDate) >= day.world.today)
      .toSorted((a, b) => b.productionOrder!.dueDate.getTime() - a.productionOrder!.dueDate.getTime())[0];
    for (const row of rows) {
      if (row === kept && day.daysAgo <= KEEP_WAITING_DAYS) continue;
      const lines = await this.remainingMaterials(day, row.productionOrder!.materials);
      // 足りないときは、入荷を待つ
      if (lines.every((line) => line.isEnough)) {
        await inspections.approveInspection(day.as("production"), row, lines);
      }
    }
  }

  /** 設計変更と、工程の見直し */
  private async reviseMasters(day: Day) {
    if (day.daysAgo === 60) {
      await this.reviseRouting(day, "P00016", "OP070", "1", "洗浄かごを替えて、一度に処理できる数が増えたため");
    }
    if (day.daysAgo === 45) {
      await this.reviseBom(day, "P00028", "M00032", "10", day.shift(2), "テーブルを固定するボルトを2本追加(設計変更)");
    }
    // これから適用する版を、前もって登録している
    if (day.daysAgo === 3) {
      await this.reviseBom(day, "P00029", "M00031", "8", day.shift(15), "本体とカバーを固定するボルトを2本追加(設計変更)");
    }
  }

  private async reviseBom(day: Day, code: string, component: string, quantity: string, effectiveFrom: string, notes: string) {
    const item = await db.item.findUniqueOrThrow({ where: { code } });
    const bom = await getBomOn(db, item.id, day.date);
    const lines = bom!.lines.map((line) => ({
      componentItemId: line.componentItemId,
      quantity: line.component.code === component ? quantity : line.quantity.toString(),
      lossRate: line.lossRate.toString(),
      notes: line.notes,
    }));
    await updateBom(day.as("production"), item.id, item.version, bomSchema.parse({ effectiveFrom, notes, lines }));
  }

  private async reviseRouting(day: Day, code: string, process: string, runMinutes: string, notes: string) {
    const item = await db.item.findUniqueOrThrow({ where: { code } });
    const routing = await getCurrentRouting(db, item.id);
    const steps = routing!.steps.map((step) => ({
      processId: step.processId,
      setupMinutes: step.setupMinutes.toString(),
      runMinutes: step.process.code === process ? runMinutes : step.runMinutes.toString(),
      outsourceUnitPrice: step.outsourceUnitPrice.toString(),
      outsourceDays: String(step.outsourceDays),
      notes: step.notes,
    }));
    await updateRouting(day.as("production"), item.id, item.version, routingSchema.parse({ notes, steps }));
  }
}
