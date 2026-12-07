import { getPositions } from "@/features/inventory/positions";
import { inspectionSchema } from "@/features/inspections/schema";
import * as inspections from "@/features/inspections/service";
import { materialMovementSchema } from "@/features/production/material-schema";
import { moveMaterials } from "@/features/production/materials";
import { productionPlanSchema } from "@/features/production/schema";
import * as production from "@/features/production/service";
import { workLogSchema } from "@/features/work-logs/schema";
import { recordWork } from "@/features/work-logs/service";
import type { Item, WorkType } from "@/generated/prisma/client";
import { fromIsoDate, startOfBusinessDay, toIsoDate } from "@/lib/format";
import { db } from "@/server/db";
import type { Staff } from "./staff";
import { DEFAULT_MEASUREMENTS, MEASUREMENTS } from "./scenario";
import type { Day } from "./world";

/** 工程ごとの担当者。先に書いた人から仕事を割り当てる */
const WORKERS: Record<string, string[]> = {
  OP010: ["E0013", "E0005"],
  OP020: ["E0005", "E0013", "E0015"],
  OP030: ["E0014", "E0015"],
  OP040: ["E0016"],
  OP070: ["E0017", "E0016", "E0013"],
  OP080: ["E0017", "E0013", "E0016"],
};
/** ログインして自分で実績を入力する作業者 */
const WORKER_WITH_ACCOUNT = "E0005";
const INSPECTOR = "E0019";
/** 1 日のうち、作業として記録する時間の上限(分)。残りは準備や片付けなど */
const DAILY_MINUTES = { FULL_TIME: 420, PART_TIME: 270 };

const DEFECT_TYPES = ["DIMENSION", "DIMENSION", "APPEARANCE", "PROCESSING", "MATERIAL"] as const;

/** 生産管理と製造現場の 1 日 */
export class Factory {
  constructor(private readonly staff: Staff) {}

  async run(day: Day) {
    // 昨日は、検査の承認と部材の出庫をしなかったことにして、デモで試せる仕事を残す
    const isLastDay = day.daysAgo === 1;
    if (!isLastDay) await this.approveInspections(day);
    await this.planSalesOrders(day);
    await this.replenish(day);
    await this.release(day);
    if (!isLastDay) await this.issueMaterials(day);
    await this.work(day);
    await this.inspect(day);
  }

  private async createPlan(
    day: Day,
    input: { item: Pick<Item, "id">; quantity: number; dueDate: string; salesOrderLineId?: string },
  ) {
    // 材料がそろう日を見込んで、早くても 3 稼働日後に始める
    const earliest = day.shift(3);
    const dueDate = input.dueDate > day.shift(1) ? input.dueDate : day.shift(1);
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
        notes: "",
      });
    const preview = await production.previewProductionPlan(plan("BACKWARD"));
    const isInTime = preview[0]!.start >= earliest;
    await production.createProductionOrder(day.as("production"), plan(isInTime ? "BACKWARD" : "FORWARD"));
  }

  /** 前の日までに確定した受注を手配する。在庫で足りるものは、在庫から出荷する */
  private async planSalesOrders(day: Day) {
    const lines = await db.salesOrderLine.findMany({
      where: {
        fromStock: false,
        salesOrder: { status: "CONFIRMED", confirmedAt: { lt: startOfBusinessDay(day.date) } },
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
      where: { status: "PLANNED", plannedStart: { lte: fromIsoDate(day.shift(5)) } },
      orderBy: { number: "asc" },
    });
    for (const row of rows) await production.releaseProductionOrder(day.as("production"), row);
  }

  /** 部材がすべてそろった製造指示から、予定より少し早めに出庫する */
  private async issueMaterials(day: Day) {
    const rows = await db.productionOrder.findMany({
      where: { status: { in: ["RELEASED", "IN_PROGRESS"] }, plannedStart: { lte: fromIsoDate(day.shift(4)) } },
      include: { materials: { include: { item: true }, orderBy: { lineNumber: "asc" } } },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    });
    for (const order of rows) {
      const waiting = order.materials.filter((line) => line.issuedQuantity.lt(line.requiredQuantity));
      if (waiting.length === 0) continue;
      const balances = await db.stockBalance.findMany({ where: { itemId: { in: waiting.map((line) => line.itemId) } } });
      const lines = waiting.map((line) => {
        const warehouseId = day.world.warehouseId(line.item.type);
        const quantity = line.requiredQuantity.sub(line.issuedQuantity);
        const onHand = balances.find((row) => row.itemId === line.itemId && row.warehouseId === warehouseId)?.quantity;
        return { materialId: line.id, warehouseId, quantity: quantity.toString(), isEnough: !!onHand?.gte(quantity) };
      });
      if (lines.some((line) => !line.isEnough)) continue;
      await moveMaterials(
        day.as("warehouse"),
        materialMovementSchema.parse({ productionOrderId: order.id, direction: "ISSUE", movedOn: day.date, lines }),
      );
    }
  }

  /** 納期の近い製造指示から、1 日に 1 工程ずつ進める。手が空いていれば、予定より早く始める */
  private async work(day: Day) {
    const { random } = day.world;
    const free = new Map<string, number>();
    const freeOf = (code: string) =>
      free.get(code) ??
      (this.staff.isOff(code, day.date)
        ? 0
        : DAILY_MINUTES[this.staff.isPartTime(code) ? "PART_TIME" : "FULL_TIME"]);
    const orders = await db.productionOrder.findMany({
      where: { status: { in: ["RELEASED", "IN_PROGRESS"] } },
      include: { materials: true, operations: { orderBy: { sequence: "asc" }, include: { process: true } } },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    });
    const steps = await db.routingStep.findMany({
      where: { routingId: { in: orders.flatMap((row) => row.routingId ?? []) } },
    });

    for (const order of orders) {
      if (order.materials.some((line) => line.issuedQuantity.lt(line.requiredQuantity))) continue;
      const index = order.operations.findIndex((row) => row.status !== "COMPLETED");
      const operation = order.operations[index];
      if (!operation || operation.isOutsourced) continue;
      const step = steps.find((row) => row.routingId === order.routingId && row.sequence === operation.sequence)!;
      const input = index > 0 ? order.operations[index - 1]!.goodQuantity : order.quantity;
      let remaining = input.sub(operation.goodQuantity).sub(operation.defectQuantity).toNumber();
      let needsSetup = operation.status === "PENDING" && step.setupMinutes.gt(0);

      for (const code of WORKERS[operation.process.code] ?? []) {
        if (remaining <= 0 || freeOf(code) < 40) continue;
        const log = (workType: WorkType, minutes: number, good: number, defect: number, isLast: boolean) => {
          free.set(code, freeOf(code) - minutes);
          const isOwn = code === WORKER_WITH_ACCOUNT;
          return recordWork(
            day.as(isOwn ? "worker" : "production"),
            workLogSchema.parse({
              operationId: operation.id,
              employeeId: isOwn ? "" : day.world.employees.get(code)!.id,
              workDate: day.date,
              workType,
              minutes: String(minutes),
              goodQuantity: String(good),
              defectQuantity: String(defect),
              defectType: defect > 0 ? random.pick(DEFECT_TYPES) : "NONE",
              notes: "",
              complete: isLast ? "YES" : "NO",
            }),
          );
        };
        if (needsSetup) {
          const minutes = Math.max(1, Math.round(step.setupMinutes.toNumber() * random.between(0.9, 1.3)));
          await log("SETUP", minutes, 0, 0, false);
          needsSetup = false;
        }
        const pace = step.runMinutes.toNumber() * random.between(0.92, 1.12);
        const count = Math.min(remaining, Math.floor(freeOf(code) / pace));
        if (count < 1) continue;
        const defect = count >= 20 && random.chance(0.14) ? Math.max(1, Math.round(count * random.between(0.005, 0.025))) : 0;
        remaining -= count;
        await log("RUN", Math.max(1, Math.round(count * pace)), count - defect, defect, remaining === 0);
      }
    }
  }

  /** 全工程が終わった製造指示の最終検査。翌日に生産管理が承認する */
  private async inspect(day: Day) {
    // 検査を登録する人が休みの日は、翌日に行う
    if (this.staff.isOff(WORKER_WITH_ACCOUNT, day.date) || this.staff.isOff(INSPECTOR, day.date)) return;
    const { random } = day.world;
    const orders = await db.productionOrder.findMany({
      where: { status: "INSPECTION", inspections: { none: { type: "FINAL", status: { not: "CANCELLED" } } } },
      include: { item: true, operations: { orderBy: { sequence: "asc" } } },
      orderBy: { number: "asc" },
    });
    for (const order of orders) {
      const quantity = order.operations.at(-1)!.goodQuantity.toNumber();
      const defect = quantity >= 50 && random.chance(0.15) ? random.int(1, 2) : 0;
      const measurements = (MEASUREMENTS[order.item.code] ?? DEFAULT_MEASUREMENTS).map(([name, lower, upper, unit]) => {
        const [from, to] = [Number(lower || "0"), Number(upper)];
        const digits = Math.max(...[lower, upper].map((value) => value.split(".")[1]?.length ?? 0));
        return {
          name,
          lowerLimit: lower,
          upperLimit: upper,
          unit,
          measuredValue: upper && (from + (to - from) * random.between(0.2, 0.8)).toFixed(digits),
          judgement: "PASS",
          notes: "",
        };
      });
      const appearance = { name: "外観", lowerLimit: "", upperLimit: "", unit: "", measuredValue: "", judgement: "PASS", notes: "きず・打痕・バリ" };
      const context = day.as("worker");
      const { id } = await inspections.createInspection(
        context,
        inspectionSchema.parse({
          type: "FINAL",
          targetId: order.id,
          warehouseId: day.world.warehouseId("PRODUCT"),
          inspectionDate: day.date,
          inspectorId: day.world.employees.get(INSPECTOR)!.id,
          quantity: String(quantity),
          notes: "",
          measurements: [...measurements, appearance],
          defects: defect > 0 ? [{ type: "APPEARANCE", quantity: String(defect), notes: "打痕" }] : [],
        }),
      );
      await inspections.requestInspectionApproval(day.as("worker"), { id, version: 1 });
    }
  }

  private async approveInspections(day: Day) {
    const rows = await db.inspection.findMany({ where: { status: "PENDING" }, orderBy: { number: "asc" } });
    for (const row of rows) await inspections.approveInspection(day.as("production"), row);
  }
}
