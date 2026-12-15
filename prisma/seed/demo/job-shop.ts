import { goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { createGoodsReceipt } from "@/features/goods-receipts/service";
import { calculateLine, toQuoteStep } from "@/features/process-steps/calculation";
import { EMPTY_STEP, type StepValues } from "@/features/process-steps/schema";
import { instructionDefaults, listInstructionLines } from "@/features/production/instructions";
import { instructionSchema } from "@/features/production/schema";
import { createInstruction } from "@/features/production/service";
import { purchaseOrderFormProps } from "@/features/purchase-orders/form-values";
import { getPurchaseOrder } from "@/features/purchase-orders/queries";
import { purchaseOrderSchema } from "@/features/purchase-orders/schema";
import * as purchasing from "@/features/purchase-orders/service";
import { getQuotation } from "@/features/quotations/queries";
import { quotationSchema } from "@/features/quotations/schema";
import * as quotations from "@/features/quotations/service";
import { salesOrderFormPropsFromQuotation } from "@/features/sales-orders/form-values";
import { waitingSalesOrders } from "@/features/sales-orders/queries";
import { salesOrderSchema } from "@/features/sales-orders/schema";
import * as orders from "@/features/sales-orders/service";
import type { FlowSetting } from "@/features/settings/system-schema";
import { recordOrderSale } from "@/features/shipments/service";
import { workLogSchema } from "@/features/work-logs/schema";
import { recordWork } from "@/features/work-logs/service";
import type { Prisma, WorkType } from "@/generated/prisma/client";
import { EMPTY_LINE } from "@/lib/document-lines";
import { fromIsoDate, startOfBusinessDay } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { JOBS, type JobSeed, type JobStep, PARTS, QUOTED_BEFORE } from "./job-data";
import { WORKERS, WORKER_WITH_ACCOUNT } from "./manufacturing";
import { type Shift, clockText } from "./shift";
import { type Account, type Day, createRandom } from "./world";

/** 承認、生産計画、最終検査、出荷、在庫を省き、見積の工程をそのまま指示書にする進め方。デモの画面は、この設定で開く */
export const SIMPLE_FLOW: FlowSetting = {
  requiresQuotationApproval: false,
  requiresPurchaseApproval: false,
  requiresFinalInspection: false,
  linksInventory: false,
  linksAttendance: false,
  usesFlowMenu: true,
};
const STANDARD_FLOW: FlowSetting = {
  requiresQuotationApproval: true,
  requiresPurchaseApproval: true,
  requiresFinalInspection: true,
  linksInventory: true,
  linksAttendance: true,
  usesFlowMenu: false,
};
export const saveFlow = (data: FlowSetting) => db.companySetting.update({ where: { id: 1 }, data });

/** 担当者の手が空かないときは、ほかの工程の人も旋盤と溶接を手伝う */
const JOB_WORKERS: Record<string, string[]> = {
  ...WORKERS,
  OP020: [...WORKERS.OP020!, "E0016"],
  OP045: [...WORKERS.OP045!, "E0017"],
};
/** 注文した材料が届くまでの稼働日 */
const MATERIAL_DAYS = 3;
/** 完成したばかりの受注を、売上にせずに 1 件残しておく期間(稼働日) */
const KEEP_WAITING_DAYS = 10;
/** 最後の数日は、外注の手配を残しておく(稼働日) */
const KEEP_OPERATIONS_DAYS = 2;
/** これより短い空き時間では、作業を始めない(分) */
const SHORTEST_WORK = 30;

const isOutsourced = (step: JobStep): step is Extract<JobStep, [string, string, ...unknown[]]> =>
  typeof step[1] === "string";

type Operation = Prisma.ProductionOrderOperationGetPayload<{ include: { process: true } }>;

/**
 * 受託加工の 1 日。見積の計算、指示書、外注と材料の発注、工数の入力、売上を、在庫を使わずに進める。
 * 作業者は、ほかの製造を終えたあとの空いた時間で作業する。請求と入金は、ほかの売上と一緒に経理が行う。
 */
export class JobShop {
  /** ほかの履歴が変わらないよう、乱数を分ける */
  private readonly random = createRandom(73);
  private readonly quoted = new Map<JobSeed, string>();
  private readonly ordered = new Map<JobSeed, string>();
  private minute = 0;

  async run(day: Day, shifts: ReadonlyMap<string, Shift>) {
    this.minute = 8 * 60 + 50;
    await saveFlow(SIMPLE_FLOW);
    try {
      await this.sell(day);
      for (const seed of JOBS) await this.quote(day, seed);
      for (const seed of JOBS) await this.order(day, seed);
      for (const seed of JOBS) await this.instruct(day, seed);
      const arrived = await this.receive(day);
      await this.orderOperations(day);
      const spare = new Map([...shifts].map(([code, shift]) => [code, shift.spare()]));
      await this.work(day, spare, arrived);
    } finally {
      await saveFlow(STANDARD_FLOW);
    }
  }

  /** 事務の仕事は、朝のうちに順に済ませる */
  private as(day: Day, account: Account) {
    this.minute += 3;
    return day.at(account, this.minute);
  }

  private async quote(day: Day, seed: JobSeed) {
    const isOnlyQuoted = seed.outcome !== undefined && seed.outcome !== "PLANNED";
    if (day.daysAgo !== seed.day + (isOnlyQuoted ? 0 : QUOTED_BEFORE)) return;
    const part = PARTS[seed.part];
    const customer = await db.customer.findUniqueOrThrow({ where: { code: seed.customer } });
    const processes = new Map((await db.process.findMany()).map((row) => [row.code, row]));
    const suppliers = new Map((await db.supplier.findMany()).map((row) => [row.code, row.id]));
    const steps = (part.steps as JobStep[]).map((step): StepValues => {
      const process = processes.get(step[0])!;
      if (isOutsourced(step)) {
        const [, supplier, price, days, notes] = step;
        return {
          ...EMPTY_STEP,
          processId: process.id,
          type: "OUTSOURCED",
          supplierId: suppliers.get(supplier)!,
          outsourceUnitPrice: String(price),
          outsourceDays: String(days),
          notes,
        };
      }
      const [, setup, run, notes = ""] = step;
      return {
        ...EMPTY_STEP,
        processId: process.id,
        setupMinutes: String(setup),
        runMinutes: String(run),
        hourlyRate: process.quoteRate.toString(),
        notes,
      };
    });
    const calculated = { quantity: String(seed.quantity), materialUnitCost: String(part.materialCost), profitRate: String(seed.rate ?? 20) };
    const { unitPrice } = calculateLine({ ...calculated, steps: steps.map(toQuoteStep) });
    // 2 回目からは、前に受注したときに登録した製品を使う
    const product = await db.item.findFirst({ where: { type: "PRODUCT", name: part.name } });
    const { id } = await quotations.createQuotation(
      this.as(day, "sales"),
      quotationSchema.parse({
        customerId: customer.id,
        salesRepId: customer.salesRepId ?? "",
        subject: seed.subject ?? part.name,
        inquiryDate: day.shift(-1),
        inquiryNotes: seed.inquiry ?? "",
        issueDate: day.date,
        validUntil: addCalendarDays(day.date, 30),
        deliveryTerms: `ご注文から約${Math.ceil(seed.lead / 5)}週間`,
        deliveryPlace: customer.address,
        paymentTerms: "貴社の支払条件による",
        notes: "",
        internalNotes: "",
        lines: [
          {
            ...EMPTY_LINE,
            ...calculated,
            itemId: product?.id ?? "",
            name: part.name,
            specification: part.drawing,
            // 10 円未満は切り上げて、見積の単価にする
            unitPrice: unitPrice.div(10).ceil().mul(10).toString(),
            processes: steps,
          },
        ],
      }),
    );
    if (seed.outcome === "DRAFT") return;
    await quotations.confirmQuotation(this.as(day, "sales"), { id, version: 1 });
    if (seed.outcome === "APPROVED") return;
    await quotations.submitQuotation(this.as(day, "sales"), { id, version: 2 }, day.date);
    if (!isOnlyQuoted) this.quoted.set(seed, id);
  }

  private async order(day: Day, seed: JobSeed) {
    const quotationId = this.quoted.get(seed);
    if (!quotationId || day.daysAgo !== seed.day) return;
    const { defaultValues } = salesOrderFormPropsFromQuotation((await getQuotation(quotationId))!);
    const { id } = await orders.createSalesOrder(
      this.as(day, "sales"),
      salesOrderSchema.parse({
        ...defaultValues,
        orderDate: day.date,
        customerOrderNumber: `${seed.customer.slice(-2)}-${this.random.int(100_000, 999_999)}`,
        lines: defaultValues.lines.map((line) => ({ ...line, dueDate: day.shift(seed.lead) })),
      }),
    );
    await orders.confirmSalesOrder(this.as(day, "sales"), { id, version: 1 });
    this.ordered.set(seed, id);
  }

  /** 受注した次の日に、見積の工程から指示書を作る。発行したら、材料をすぐに注文する */
  private async instruct(day: Day, seed: JobSeed) {
    const salesOrderId = this.ordered.get(seed);
    if (!salesOrderId || day.daysAgo >= seed.day) return;
    const line = (await listInstructionLines(db, salesOrderId)).find((row) => row.unplanned.gt(0));
    if (!line) return;
    const defaults = await instructionDefaults(db, line, day.date);
    const processes = new Map((await db.process.findMany()).map((row) => [row.id, row.code]));
    const manager = day.world.employees.get("E0014")!;
    const release = seed.outcome !== "PLANNED";
    const { id } = await createInstruction(this.as(day, "production"), {
      values: instructionSchema.parse({
        ...defaults,
        departmentId: manager.departmentId,
        managerId: manager.id,
        steps: defaults.steps.map((step) => ({
          ...step,
          assigneeId:
            step.type === "OUTSOURCED"
              ? ""
              : step.assigneeId || day.world.employees.get(WORKERS[processes.get(step.processId)!]![0]!)!.id,
        })),
      }),
      release,
    });
    if (release && !seed.hasMaterial) await this.buyMaterial(day, seed, id);
  }

  private async buyMaterial(day: Day, seed: JobSeed, productionOrderId: string) {
    const { material, materialCost } = PARTS[seed.part];
    const supplier = await db.supplier.findUniqueOrThrow({ where: { code: material.supplier } });
    const { address } = await db.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    const { id } = await purchasing.createPurchaseOrder(
      this.as(day, "purchasing"),
      purchaseOrderSchema.parse({
        type: "MATERIAL",
        supplierId: supplier.id,
        orderDate: day.date,
        productionOrderId,
        deliveryPlace: address,
        notes: "",
        internalNotes: "",
        lines: [
          {
            ...EMPTY_LINE,
            name: material.name,
            specification: material.specification,
            quantity: String(seed.quantity),
            unitPrice: String(Math.round((materialCost * this.random.between(0.94, 1.06)) / 10) * 10),
            dueDate: day.shift(MATERIAL_DAYS),
          },
        ],
      }),
    );
    await purchasing.placePurchaseOrder(this.as(day, "purchasing"), { id, version: 1 });
  }

  /** 届いた材料と加工品を受け入れる。加工品を受け入れると、外注の工程が終わる。材料の届いた指示書を返す */
  private async receive(day: Day) {
    const rows = await db.purchaseOrder.findMany({
      where: {
        status: "ORDERED",
        lines: { some: { dueDate: { lte: fromIsoDate(day.date) } } },
        OR: [
          { productionOrder: { linksInventory: false } },
          { lines: { some: { operation: { productionOrder: { linksInventory: false } } } } },
        ],
      },
      include: { lines: true },
      orderBy: { number: "asc" },
    });
    for (const row of rows) {
      await createGoodsReceipt(
        this.as(day, "warehouse"),
        goodsReceiptSchema.parse({
          purchaseOrderId: row.id,
          orderVersion: row.version,
          warehouseId: day.world.warehouseId("MATERIAL"),
          receiptDate: day.date,
          deliveryNoteNumber: `D${this.random.int(10_000, 99_999)}`,
          notes: "",
          lines: row.lines.map((line) => ({
            purchaseOrderLineId: line.id,
            deliveredQuantity: line.quantity.toString(),
            rejectedQuantity: "0",
            rejectReason: "",
          })),
        }),
      );
    }
    return new Set(rows.map((row) => row.productionOrderId));
  }

  /** 前の工程が終わったものから、協力会社へ加工を依頼する。渡す品物を、加工依頼書に書く */
  private async orderOperations(day: Day) {
    if (day.daysAgo <= KEEP_OPERATIONS_DAYS) return;
    const rows = await db.productionOrder.findMany({
      where: { linksInventory: false, status: { in: ["RELEASED", "IN_PROGRESS"] } },
      include: {
        item: { include: { product: true } },
        purchaseOrders: { where: { status: "ORDERED" } },
        operations: { orderBy: { sequence: "asc" }, include: { purchaseOrderLines: true } },
      },
      orderBy: { number: "asc" },
    });
    for (const row of rows) {
      const index = row.operations.findIndex((operation) => operation.status !== "COMPLETED");
      const next = row.operations[index]!;
      if (!next.isOutsourced || next.purchaseOrderLines.length > 0 || row.purchaseOrders.length > 0) continue;
      const { id } = await purchasing.orderOperation(this.as(day, "purchasing"), next.id);
      const { defaultValues } = purchaseOrderFormProps((await getPurchaseOrder(id))!);
      const quantity = defaultValues.lines[0]!.quantity;
      await purchasing.updatePurchaseOrder(
        this.as(day, "purchasing"),
        { id, version: 1 },
        purchaseOrderSchema.parse({
          ...defaultValues,
          suppliedItems: [
            `${row.item.name} ${index === 0 ? "材料" : "前工程まで加工済みの品物"} ${quantity}${row.item.unit}`,
            `図面 ${row.item.product!.drawingNumber} 1部`,
          ].join("\n"),
        }),
      );
      await purchasing.placePurchaseOrder(this.as(day, "purchasing"), { id, version: 2 });
    }
  }

  /** 納期の近い指示書から進める。作業者の空いた時間で、段取り、初品の検査、加工の順に記録する */
  private async work(day: Day, spare: ReadonlyMap<string, Shift[]>, arrived: ReadonlySet<string | null>) {
    const rows = await db.productionOrder.findMany({
      where: {
        linksInventory: false,
        status: { in: ["RELEASED", "IN_PROGRESS"] },
        releasedAt: { lt: startOfBusinessDay(day.date) },
        purchaseOrders: { none: { status: "ORDERED" } },
      },
      include: {
        salesOrderLine: true,
        item: true,
        operations: { orderBy: { sequence: "asc" }, include: { process: true } },
      },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    });
    for (const row of rows) {
      const salesOrderId = row.salesOrderLine!.salesOrderId;
      const pace = JOBS.find((seed) => this.ordered.get(seed) === salesOrderId)!.pace ?? 1;
      let earliest = arrived.has(row.id) ? this.minute : 0;
      let available = row.quantity.toNumber();
      for (const operation of row.operations) {
        if (operation.status === "COMPLETED") {
          available = operation.goodQuantity.toNumber();
          earliest = Math.max(earliest, day.minuteOf(operation.completedAt));
          continue;
        }
        if (operation.isOutsourced) break;
        const result = await this.process(day, spare, operation, { available, earliest, pace });
        if (!result) break;
        ({ available, earliest } = result);
      }
    }
  }

  /** 1 つの工程を、その日のうちに進められるところまで進める。終わったときだけ、次の工程に渡す数と時刻を返す */
  private async process(
    day: Day,
    spare: ReadonlyMap<string, Shift[]>,
    operation: Operation,
    start: { available: number; earliest: number; pace: number },
  ) {
    const isInspection = operation.process.code === "OP090";
    let { earliest } = start;
    let remaining = start.available - operation.goodQuantity.toNumber() - operation.defectQuantity.toNumber();
    let good = operation.goodQuantity.toNumber();
    let needsSetup = operation.status === "PENDING";
    const candidates = JOB_WORKERS[operation.process.code]!.flatMap((code) =>
      spare.get(code)!.map((shift) => ({ code, shift })),
    );
    for (const { code, shift } of candidates) {
      const setup = needsSetup ? Math.max(1, Math.round(operation.setupMinutes.toNumber() * this.random.between(0.9, 1.25))) : 0;
      if (shift.free(earliest) < Math.max(SHORTEST_WORK, setup + 15)) continue;
      const log = async (workType: WorkType, minutes: number, quantity = 0, complete = false) => {
        const times = shift.take(minutes, earliest);
        const isOwn = code === WORKER_WITH_ACCOUNT;
        await recordWork(
          day.at(isOwn ? "worker" : "production", times.end + 2),
          workLogSchema.parse({
            operationId: operation.id,
            employeeId: isOwn ? "" : day.world.employees.get(code)!.id,
            workDate: day.date,
            workType,
            startTime: clockText(times.start),
            endTime: clockText(times.end),
            breakMinutes: String(times.breakMinutes),
            goodQuantity: String(quantity),
            defectQuantity: "0",
            defectCategoryId: "",
            notes: "",
            complete: complete ? "YES" : "NO",
          }),
        );
        earliest = times.end;
      };
      if (needsSetup) {
        await log("SETUP", setup);
        needsSetup = false;
        // 続けて加工する前に、初品の寸法を測る
        if (!isInspection) await log("INSPECTION", this.random.int(5, 12));
      }
      const unit = operation.runMinutes.toNumber() * start.pace * this.random.between(0.92, 1.1);
      const count = Math.min(remaining, Math.floor(shift.free(earliest) / unit));
      if (count < 1) continue;
      remaining -= count;
      good += count;
      await log(isInspection ? "INSPECTION" : "RUN", Math.max(1, Math.round(count * unit)), count, remaining === 0);
      if (remaining === 0) return { available: good, earliest };
    }
    return null;
  }

  /** 前の日までに完成した受注を、売上にする。最後の数日は、完成したばかりの 1 件を残す */
  private async sell(day: Day) {
    const { saleable } = await waitingSalesOrders();
    const rows = await db.salesOrder.findMany({
      where: { id: { in: saleable } },
      include: { lines: { include: { productionOrders: true } } },
    });
    const completedAt = (row: (typeof rows)[number]) =>
      Math.max(...row.lines.flatMap((line) => line.productionOrders.map((order) => order.completedAt?.getTime() ?? 0)));
    const waiting = rows.toSorted((a, b) => completedAt(a) - completedAt(b));
    const kept = day.daysAgo <= KEEP_WAITING_DAYS ? waiting.at(-1) : undefined;
    for (const { id, version } of waiting.filter((row) => row !== kept)) {
      await recordOrderSale(this.as(day, "warehouse"), { id, version, salesDate: day.date });
    }
  }
}
