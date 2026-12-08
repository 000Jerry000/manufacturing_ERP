import { defectReportSchema, investigationSchema } from "@/features/defect-reports/schema";
import * as defects from "@/features/defect-reports/service";
import { type StandardDetail, findCurrentStandard } from "@/features/inspection-standards/queries";
import { type StandardFormValues, standardSchema } from "@/features/inspection-standards/schema";
import { createStandard, reviseStandard } from "@/features/inspection-standards/service";
import { standardMeasurements } from "@/features/inspections/form-values";
import { type InspectionFormValues, inspectionSchema } from "@/features/inspections/schema";
import * as inspections from "@/features/inspections/service";
import type { Inspection } from "@/generated/prisma/client";
import { fromIsoDate, startOfBusinessDay } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { db } from "@/server/db";
import { idsByCode } from "../helpers";
import {
  CASES,
  type CaseSeed,
  DEFAULT_STANDARD,
  FINAL_STANDARDS,
  IN_PROCESS_STANDARDS,
  RECEIVING_STANDARDS,
  REPORTED_CASES,
  REVISED_STANDARD,
} from "./quality-data";
import type { Staff } from "./staff";
import { type Day, createRandom } from "./world";

/** 検査結果を登録する作業者と、検査した人 */
const RECORDER = "E0005";
const INSPECTOR = "E0019";

type ItemSeed = (typeof DEFAULT_STANDARD)[number];
type Defect = { code: string; quantity: string; notes: string };
/** 対応を進めている不適合 */
type Case = { id: string; seed: CaseSeed; opened: number; isNeglected: boolean };

/** 検査、検査基準、不適合への対応 */
export class Quality {
  private readonly random = createRandom(23);
  private readonly cases: Case[] = [];
  private hasNeglected = false;
  private hasSpecial = false;

  constructor(private readonly staff: Staff) {}

  /** 発注や出庫より前に行う仕事。前の日に終わった工程を検査し、不適合への対応を進める */
  async start(day: Day) {
    if (day.date === day.world.dates[0]) await this.registerStandards(day);
    if (day.daysAgo === REVISED_STANDARD.day) await this.revise(day);
    await this.inspectOperations(day);
    await this.report(day);
    await this.followUp(day);
  }

  // ---- 検査基準 --------------------------------------------

  private async registerStandards(day: Day) {
    const itemId = idsByCode(await db.item.findMany());
    const processId = idsByCode(await db.process.findMany());
    const register = (
      code: string,
      items: ItemSeed[],
      values: Pick<StandardFormValues, "type"> & Partial<Omit<StandardFormValues, "items">>,
    ) =>
      createStandard(
        day.as("production"),
        standardSchema.parse({
          itemId: itemId(code),
          processId: "",
          sampling: "ALL",
          sampleSize: "",
          allowedDefectRate: "0",
          notes: "",
          ...values,
          items: items.map(this.itemValues),
        }),
      );
    const products = await db.item.findMany({ where: { type: "PRODUCT", isActive: true }, orderBy: { code: "asc" } });
    for (const { code } of products) {
      await register(code, FINAL_STANDARDS[code] ?? DEFAULT_STANDARD, { type: "FINAL", allowedDefectRate: "2" });
    }
    for (const [code, process, items] of IN_PROCESS_STANDARDS) {
      await register(code, items, {
        type: "IN_PROCESS",
        processId: processId(process),
        sampling: "SAMPLE",
        sampleSize: "3",
      });
    }
    for (const [code, sampleSize, items] of RECEIVING_STANDARDS) {
      await register(code, items, { type: "RECEIVING", sampling: "SAMPLE", sampleSize });
    }
  }

  private itemValues = (item: ItemSeed): StandardFormValues["items"][number] => ({
    name: item.name,
    method: item.method,
    lowerLimit: "upper" in item ? (item.lower ?? "") : "",
    upperLimit: "upper" in item ? item.upper : "",
    unit: "upper" in item ? item.unit : "",
    criteria: "criteria" in item ? item.criteria : "",
  });

  private async revise(day: Day) {
    const item = await db.item.findUniqueOrThrow({ where: { code: REVISED_STANDARD.product } });
    const current = (await findCurrentStandard(db, { itemId: item.id, type: "FINAL", processId: null }))!;
    await reviseStandard(
      day.as("production"),
      current,
      standardSchema.parse({
        itemId: item.id,
        type: "FINAL",
        processId: "",
        sampling: current.sampling,
        sampleSize: "",
        allowedDefectRate: current.allowedDefectRate.toString(),
        notes: REVISED_STANDARD.notes,
        items: [...FINAL_STANDARDS[REVISED_STANDARD.product]!, REVISED_STANDARD.item].map(this.itemValues),
      }),
    );
  }

  // ---- 検査 ------------------------------------------------

  /** 検査を登録する人が休みの日は、翌日に行う */
  private isAbsent = (day: Day) => this.staff.isOff(RECORDER, day.date) || this.staff.isOff(INSPECTOR, day.date);

  /** 規格の中央に近い測定値。isOut なら、最初の項目が上限をわずかに外れる */
  private measure(standard: StandardDetail, isOut: boolean): InspectionFormValues["measurements"] {
    return standardMeasurements(standard.items).map((line, index) => {
      if (!line.upperLimit) return line;
      const [lower, upper] = [Number(line.lowerLimit || "0"), Number(line.upperLimit)];
      const digits = Math.max(...[line.lowerLimit, line.upperLimit].map((value) => value.split(".")[1]?.length ?? 0), 2);
      const value = isOut && index === 0 ? upper + 10 ** -digits : lower + (upper - lower) * this.random.between(0.2, 0.8);
      return { ...line, measuredValue: value.toFixed(digits) };
    });
  }

  private async inspect(
    day: Day,
    standard: StandardDetail,
    input: Pick<InspectionFormValues, "type" | "targetId" | "warehouseId" | "quantity">,
    { defect, isOut = false }: { defect?: Defect; isOut?: boolean },
  ) {
    const { id } = await inspections.createInspection(
      day.as("worker"),
      inspectionSchema.parse({
        ...input,
        inspectionDate: day.date,
        inspectorId: day.world.employees.get(INSPECTOR)!.id,
        standardId: standard.id,
        notes: isOut ? "上限をわずかに外れたが、組み付けに影響しないことを得意先に確認し、特別採用とする。" : "",
        measurements: this.measure(standard, isOut),
        defects: defect
          ? [{ defectCategoryId: day.world.defectId(defect.code), quantity: defect.quantity, notes: defect.notes }]
          : [],
      }),
    );
    await inspections.requestInspectionApproval(day.as("worker"), { id, version: 1 });
    const row = await db.inspection.findUniqueOrThrow({ where: { id } });
    if (defect && row.result === "FAILED") await this.openFromInspection(day, row, defect);
    return row;
  }

  /** 前の日に終わった工程から、基準で決めた数を抜き取る */
  private async inspectOperations(day: Day) {
    if (this.isAbsent(day)) return;
    const rows = await db.productionOrderOperation.findMany({
      where: {
        status: "COMPLETED",
        isOutsourced: false,
        completedAt: { gte: startOfBusinessDay(day.shift(-1)), lt: startOfBusinessDay(day.date) },
        productionOrder: { status: "IN_PROGRESS" },
        inspections: { none: {} },
        goodQuantity: { gte: 3 },
      },
      include: { productionOrder: { include: { operations: true } } },
      orderBy: [{ productionOrder: { number: "asc" } }, { sequence: "asc" }],
    });
    for (const row of rows) {
      const { itemId, operations } = row.productionOrder;
      const next = operations.find((operation) => operation.sequence === row.sequence + 1);
      const standard = await findCurrentStandard(db, { itemId, type: "IN_PROCESS", processId: row.processId });
      if (!standard || next?.status !== "PENDING") continue;
      const defect = this.random.chance(0.08) && { code: "DIMENSION", quantity: "1", notes: "外径が上限を超えている" };
      const inspection = await this.inspect(
        day,
        standard,
        { type: "IN_PROCESS", targetId: row.id, warehouseId: "", quantity: standard.sampleSize!.toString() },
        { defect: defect || undefined },
      );
      await inspections.approveInspection(day.as("production"), inspection);
    }
  }

  /** その日に届いた材料の受入検査。最後の日の分は、承認待ちで残す */
  async inspectReceipts(day: Day) {
    if (this.isAbsent(day)) return;
    const lines = await db.goodsReceiptLine.findMany({
      where: { goodsReceipt: { receiptDate: fromIsoDate(day.date), cancelledAt: null }, acceptedQuantity: { gt: 0 } },
      include: { purchaseOrderLine: { include: { item: { include: { material: true } } } } },
      orderBy: { id: "asc" },
    });
    for (const line of lines) {
      const { item } = line.purchaseOrderLine;
      const standard = item && (await findCurrentStandard(db, { itemId: item.id, type: "RECEIVING", processId: null }));
      if (!item || !standard?.sampleSize) continue;
      const quantity = standard.sampleSize.lt(line.acceptedQuantity) ? standard.sampleSize : line.acceptedQuantity;
      const lot = toDecimal(item.material!.orderLot);
      // 棒材 1 本分や、板材 1 枚分を不合格にする
      const rejected = lot.lte(toDecimal(quantity)) && lot.lt(toDecimal(line.acceptedQuantity)) ? lot.toString() : null;
      const defect =
        rejected && this.random.chance(0.07) ? { code: "MATERIAL", quantity: rejected, notes: "表面に深いきずがある" } : undefined;
      const inspection = await this.inspect(
        day,
        standard,
        { type: "RECEIVING", targetId: line.id, warehouseId: day.world.warehouseId("MATERIAL"), quantity: quantity.toString() },
        { defect },
      );
      if (day.daysAgo > 1) await inspections.approveInspection(day.as("production"), inspection);
    }
  }

  /** 前の日までに全工程が終わった製造指示の最終検査。承認は、次の日に完成を登録するときに行う */
  async inspectProducts(day: Day) {
    if (this.isAbsent(day)) return;
    const orders = await db.productionOrder.findMany({
      where: { status: "INSPECTION", inspections: { none: { type: "FINAL", status: { not: "CANCELLED" } } } },
      include: { item: true, operations: { orderBy: { sequence: "asc" } } },
      orderBy: { number: "asc" },
    });
    for (const order of orders) {
      const standard = (await findCurrentStandard(db, { itemId: order.itemId, type: "FINAL", processId: null }))!;
      const quantity = order.operations.at(-1)!.goodQuantity.toNumber();
      const count = quantity >= 50 && this.random.chance(0.22) ? this.random.int(1, 3) : 0;
      const isOut = !this.hasSpecial && day.daysAgo <= 40 && count === 0 && standard.items[0]!.lowerLimit !== null;
      if (isOut) this.hasSpecial = true;
      await this.inspect(
        day,
        standard,
        {
          type: "FINAL",
          targetId: order.id,
          warehouseId: day.world.warehouseId("PRODUCT"),
          quantity: String(quantity),
        },
        { isOut, defect: count > 0 ? { code: "APPEARANCE", quantity: String(count), notes: "打痕" } : undefined },
      );
    }
  }

  // ---- 不適合 ----------------------------------------------

  private async open(
    day: Day,
    seed: CaseSeed,
    values: { category: string; itemId: string; quantity: string; inspectionId?: string; workLogId?: string; customerId?: string },
  ) {
    const { category, ...rest } = values;
    const { id } = await defects.createDefectReport(
      day.as("worker"),
      defectReportSchema.parse({
        source: rest.inspectionId ? "INSPECTION" : rest.workLogId ? "PRODUCTION" : "CUSTOMER",
        occurredOn: day.date,
        inspectionId: "",
        workLogId: "",
        productionNumber: "",
        customerId: "",
        supplierId: "",
        ...rest,
        defectCategoryId: day.world.defectId(category),
        description: seed.description,
        reporterId: day.world.employees.get(INSPECTOR)!.id,
      }),
    );
    // 最近の 1 件は、対策の期限を過ぎても終わっていないことにする
    const isNeglected = !this.hasNeglected && day.daysAgo <= 24 && day.daysAgo > 9;
    if (isNeglected) this.hasNeglected = true;
    this.cases.push({ id, seed, opened: day.world.dates.indexOf(day.date), isNeglected });
  }

  private openFromInspection = (day: Day, row: Inspection, defect: Defect) =>
    this.open(day, this.random.pick(CASES[defect.code]!), {
      category: defect.code,
      itemId: row.itemId,
      quantity: defect.quantity,
      inspectionId: row.id,
    });

  /** 前の日の作業でまとまった不良が出たときと、得意先から連絡を受けたときに報告する */
  private async report(day: Day) {
    const logs = await db.workLog.findMany({
      where: { workDate: fromIsoDate(day.shift(-1)), cancelledAt: null, defectQuantity: { gte: 3 } },
      include: { defectCategory: true, operation: { include: { productionOrder: true } } },
      orderBy: { id: "asc" },
    });
    for (const log of logs) {
      const seeds = CASES[log.defectCategory!.code];
      if (!seeds || !this.random.chance(0.5)) continue;
      await this.open(day, this.random.pick(seeds), {
        category: log.defectCategory!.code,
        itemId: log.operation.productionOrder.itemId,
        quantity: log.defectQuantity.toString(),
        workLogId: log.id,
      });
    }
    for (const seed of REPORTED_CASES.filter((row) => row.day === day.daysAgo)) {
      const item = await db.item.findUniqueOrThrow({ where: { code: seed.product } });
      const customer = await db.customer.findUniqueOrThrow({ where: { code: seed.customer } });
      await this.open(day, seed, {
        category: seed.category,
        itemId: item.id,
        quantity: seed.quantity,
        customerId: customer.id,
      });
    }
  }

  private async followUp(day: Day) {
    const today = day.world.dates.indexOf(day.date);
    for (const row of this.cases) await this.advance(day, row, today - row.opened);
  }

  /** 1 日目に原因と対策を決め、3 日目から 1 件ずつ実施し、7 日目に効果を確かめて、8 日目に完了にする */
  private async advance(day: Day, { id, seed, isNeglected }: Case, age: number) {
    if (seed.actions.length === 0 || age < 1 || age > 8) return;
    const load = () =>
      db.defectReport.findUniqueOrThrow({
        where: { id },
        include: { actions: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
      });
    const report = await load();
    if (age === 1) {
      await defects.investigateDefect(
        day.as("production"),
        investigationSchema.parse({
          id,
          version: report.version,
          cause: seed.cause,
          disposition: seed.disposition,
          dispositionNotes: seed.dispositionNotes,
        }),
      );
      for (const action of seed.actions) {
        const { version } = await load();
        await defects.addCorrectiveAction(day.as("production"), {
          id,
          version,
          type: action.type,
          description: action.description,
          assigneeId: day.world.employees.get(action.assignee)!.id,
          dueDate: day.shift(action.type === "IMMEDIATE" ? 2 : 6),
        });
      }
      return;
    }
    const actions = report.actions.map((action) => ({
      ...action,
      seed: seed.actions.find((row) => row.description === action.description)!,
    }));
    if (age === 3 || age === 5) {
      const [action] = actions.filter((row) => row.status === "OPEN");
      const isLast = actions.filter((row) => row.status === "OPEN").length === 1;
      if (!action || (isNeglected && isLast)) return;
      const { result } = action.seed;
      await defects.completeCorrectiveAction(day.as("worker"), { id: action.id, completedOn: day.date, result });
    }
    if (age === 7) {
      for (const action of actions.filter((row) => row.status === "DONE")) {
        const { verification } = action.seed;
        await defects.verifyCorrectiveAction(day.as("production"), { id: action.id, verification });
      }
    }
    if (age === 8 && actions.every((row) => row.status === "VERIFIED")) {
      await defects.closeDefectReport(day.as("production"), report, "対策の効果を確認できたため、完了とする。");
    }
  }
}
