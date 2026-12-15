import { goodsReceiptSchema } from "@/features/goods-receipts/schema";
import { createGoodsReceipt } from "@/features/goods-receipts/service";
import { adjustStock, transferStock } from "@/features/inventory/service";
import { updateMaterialSchema } from "@/features/materials/schema";
import { updateMaterial } from "@/features/materials/service";
import * as purchasing from "@/features/purchase-orders/service";
import { purchaseRequestSchema } from "@/features/purchase-requests/schema";
import * as requests from "@/features/purchase-requests/service";
import { returnableInclude, returnableQuantityOf } from "@/features/purchase-returns/queries";
import { type ReturnHandling, purchaseReturnSchema } from "@/features/purchase-returns/schema";
import { createPurchaseReturn } from "@/features/purchase-returns/service";
import { roundUpToLot } from "@/features/replenishment/calc";
import { getSuggestions } from "@/features/replenishment/queries";
import { EMPTY_LINE } from "@/lib/document-lines";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { weekdayOf } from "@/lib/work-calendar";
import { db } from "@/server/db";
import type { Day } from "./world";

/** 発注した明細ごとの、届く日と届き方 */
type Delivery = { on: string; isSplit: boolean; hasReject: boolean };

/** 仕入れた消耗品を、決まった間隔で使う [材料, 数量] */
const CONSUMPTION: [code: string, quantity: string][] = [["M00038", "18"], ["M00039", "4"], ["M00040", "60"]];

/** 在庫を持たない工具や保護具の購買依頼。最後の 2 件は、発注待ちと承認待ちで残す */
const TOOL_REQUESTS: { day: number; purpose: string; supplier?: string; lines: [name: string, spec: string, quantity: string, unit: string, price: string][] }[] = [
  { day: 96, purpose: "旋盤の刃先交換", lines: [["旋削チップ", "CNMG120408 鋼用", "30", "個", "820"], ["旋削チップ", "DNMG150604 仕上げ用", "20", "個", "940"]] },
  { day: 83, purpose: "検査用の定盤の研磨直し", supplier: "S0009", lines: [["精密定盤の研磨", "500×500 精度0級に修正", "2", "台", "38000"]] },
  { day: 71, purpose: "測定器の更新", lines: [["デジタルノギス", "150mm 防水", "3", "個", "14800"]] },
  { day: 47, purpose: "エンドミルの補充", lines: [["超硬エンドミル", "φ10 4枚刃", "12", "本", "6200"], ["超硬エンドミル", "φ6 4枚刃", "12", "本", "3900"]] },
  { day: 23, purpose: "保護具の補充", lines: [["耐切創手袋", "Lサイズ 10双入", "4", "箱", "6800"], ["保護めがね", "くもり止め", "15", "個", "950"]] },
  { day: 2, purpose: "穴あけ工程の工具の補充", lines: [["ハイスドリル", "φ8.5", "20", "本", "1150"], ["スパイラルタップ", "M10×1.5", "10", "本", "2400"]] },
  { day: 1, purpose: "研削砥石の交換", lines: [["平形砥石", "205×19×31.75 WA60", "2", "個", "8600"]] },
];

/** 受け入れたあとに不良が見つかり、仕入先へ返品する日 */
const RETURNS: { day: number; reason: string; handling: ReturnHandling }[] = [
  { day: 104, reason: "切断したところ、内部に割れが見つかった", handling: "REPLACE" },
  { day: 66, reason: "材質の違う品物が混ざっていた", handling: "REPLACE" },
  { day: 38, reason: "外径が公差を外れていた", handling: "REFUND" },
  { day: 9, reason: "開梱後に深いきずが見つかった", handling: "REFUND" },
];

/** 梱包資材を、材料倉庫と第二倉庫の間で移す */
const TRAYS = "M00040";
const TRANSFERS: { day: number; to: "RESERVE" | "MAIN"; quantity: string; reason: string }[] = [
  { day: 88, to: "RESERVE", quantity: "50", reason: "予備を分けて保管" },
  { day: 52, to: "RESERVE", quantity: "50", reason: "予備を分けて保管" },
  { day: 30, to: "MAIN", quantity: "50", reason: "出荷が多いため戻す" },
];

/** 仕入先から値上げの連絡があり、標準仕入単価を変えた日 */
const PRICE_RISE = { day: 64, rate: "1.06", codes: ["M00002", "M00005", "M00021", "M00022", "M00023"] };

/** 購買と、倉庫の入荷の 1 日 */
export class Purchasing {
  private readonly deliveries = new Map<string, Delivery>();
  private hasLateDelivery = false;

  async run(day: Day) {
    await this.approveWaiting(day);
    await this.receive(day);
    await this.raisePrices(day);
    await this.orderSubcontracts(day);
    await this.orderMaterials(day);
    await this.requestTools(day);
    await this.returnDefects(day);
    await this.transfer(day);
    await this.consume(day);
  }

  private async approveWaiting(day: Day) {
    const rows = await db.purchaseOrder.findMany({ where: { status: "PENDING" }, orderBy: { number: "asc" } });
    for (const row of rows) await purchasing.approvePurchaseOrder(day.as("management"), row);
  }

  private async request(day: Day, id: string) {
    await purchasing.requestPurchaseOrderApproval(day.as("purchasing"), { id, version: 1 });
  }

  private async raisePrices(day: Day) {
    if (day.daysAgo !== PRICE_RISE.day) return;
    const items = await db.item.findMany({
      where: { code: { in: PRICE_RISE.codes } },
      include: { material: true },
      orderBy: { code: "asc" },
    });
    for (const { material, ...item } of items) {
      const { id, version, values } = updateMaterialSchema.parse({
        id: item.id,
        version: item.version,
        values: {
          ...item,
          safetyStock: item.safetyStock.toString(),
          leadTimeDays: String(item.leadTimeDays),
          categoryId: material!.categoryId,
          grade: material!.grade,
          dimensions: material!.dimensions,
          standardCost: toDecimal(item.standardCost).mul(PRICE_RISE.rate).ceil().toString(),
          reorderPoint: material!.reorderPoint.toString(),
          orderLot: material!.orderLot.toString(),
          defaultSupplierId: material!.defaultSupplierId ?? "",
        },
      });
      await updateMaterial(day.as("purchasing"), id, version, values);
    }
  }

  /** 購買の担当者が依頼を承認し、その日のうちに仕入先ごとに発注する */
  private async orderRequest(day: Day, id: string) {
    await requests.approvePurchaseRequest(day.as("purchasing"), { id, version: 2 });
    const lines = await db.purchaseRequestLine.findMany({ where: { purchaseRequestId: id } });
    const orders = await purchasing.orderRequestLines(
      day.as("purchasing"),
      lines.map((line) => ({ id: line.id, supplierId: line.supplierId! })),
    );
    for (const order of orders) await this.request(day, order.id);
  }

  /** 月・水・金に、倉庫の担当者が、発注点を下回った材料の購買を依頼する */
  private async orderMaterials(day: Day) {
    if (weekdayOf(day.date) % 2 === 0) return;
    // 最後の数日は急ぐものだけを手配し、残りは手配の提案に残す
    const suggestions = (await getSuggestions(db, { today: day.date })).filter(
      (row) => day.daysAgo > 6 || row.urgency === "LATE",
    );
    if (suggestions.length === 0) return;
    const materials = await db.material.findMany({
      where: { itemId: { in: suggestions.map(({ position }) => position.itemId) } },
    });
    const { id } = await requests.requestReorder(
      day.as("warehouse"),
      suggestions.map(({ position }) => {
        const { orderLot } = materials.find((material) => material.itemId === position.itemId)!;
        // すぐに次の手配が必要にならないよう、安全在庫の 1.5 倍まで戻す
        const quantity = position.safetyStock.mul("1.5").sub(position.projected);
        return { itemId: position.itemId, quantity: roundUpToLot(quantity, orderLot).toString() };
      }),
    );
    await requests.requestPurchaseRequestApproval(day.as("warehouse"), { id, version: 1 });
    await this.orderRequest(day, id);
  }

  /** 製造の担当者が、工具や保護具の購入を依頼する */
  private async requestTools(day: Day) {
    const seed = TOOL_REQUESTS.find((row) => row.day === day.daysAgo);
    if (!seed) return;
    const supplier = await db.supplier.findUniqueOrThrow({ where: { code: seed.supplier ?? "S0010" } });
    const department = await db.department.findFirstOrThrow({ where: { name: "製造部" } });
    const { id } = await requests.createPurchaseRequest(
      day.as("production"),
      purchaseRequestSchema.parse({
        requestDate: day.date,
        departmentId: department.id,
        purpose: seed.purpose,
        notes: "",
        lines: seed.lines.map(([name, specification, quantity, unit, unitPrice]) => ({
          ...EMPTY_LINE,
          itemId: "",
          name,
          specification,
          quantity,
          unit,
          unitPrice,
          dueDate: day.shift(5),
          supplierId: supplier.id,
        })),
      }),
    );
    await requests.requestPurchaseRequestApproval(day.as("production"), { id, version: 1 });
    if (day.daysAgo > 2) await this.orderRequest(day, id);
    else if (day.daysAgo === 2) await requests.approvePurchaseRequest(day.as("purchasing"), { id, version: 2 });
  }

  /** 最近受け入れた材料から 1 件を選び、発注単位 1 つ分を返品する */
  private async returnDefects(day: Day) {
    const seed = RETURNS.find((row) => row.day === day.daysAgo);
    if (!seed) return;
    const warehouseId = day.world.warehouseId("MATERIAL");
    const lines = await db.goodsReceiptLine.findMany({
      where: {
        goodsReceipt: { cancelledAt: null, receiptDate: { gte: fromIsoDate(day.shift(-8)) } },
        purchaseOrderLine: { item: { material: { category: { code: { in: ["STEEL", "STAINLESS", "ALUMINUM"] } } } } },
      },
      include: {
        ...returnableInclude,
        goodsReceipt: true,
        purchaseOrderLine: {
          include: { item: { include: { material: true, stockBalances: { where: { warehouseId } } } } },
        },
      },
      orderBy: { id: "desc" },
    });
    const target = lines.find((line) => {
      const { material, stockBalances } = line.purchaseOrderLine.item!;
      const lot = toDecimal(material!.orderLot);
      return returnableQuantityOf(line).gt(lot) && toDecimal(stockBalances[0]?.quantity ?? 0).gt(lot);
    });
    if (!target) return;
    await createPurchaseReturn(
      day.as("warehouse"),
      purchaseReturnSchema.parse({
        goodsReceiptId: target.goodsReceiptId,
        receiptVersion: target.goodsReceipt.version,
        warehouseId,
        returnDate: day.date,
        reason: seed.reason,
        handling: seed.handling,
        notes: "",
        lines: [
          {
            goodsReceiptLineId: target.id,
            quantity: target.purchaseOrderLine.item!.material!.orderLot.toString(),
          },
        ],
      }),
    );
    // 代替品は、数日後に届く
    this.deliveries.set(target.purchaseOrderLineId, { on: day.shift(3), isSplit: false, hasReject: false });
  }

  private async transfer(day: Day) {
    const seed = TRANSFERS.find((row) => row.day === day.daysAgo);
    if (!seed) return;
    const item = await db.item.findUniqueOrThrow({ where: { code: TRAYS } });
    const reserve = await db.warehouse.findUniqueOrThrow({ where: { code: "W03" } });
    const main = day.world.warehouseId("MATERIAL");
    const [fromWarehouseId, toWarehouseId] = seed.to === "RESERVE" ? [main, reserve.id] : [reserve.id, main];
    await transferStock(day.as("warehouse"), {
      itemId: item.id,
      fromWarehouseId,
      toWarehouseId,
      quantity: seed.quantity,
      movedOn: day.date,
      reason: seed.reason,
    });
  }

  /** 前の工程が終わった外注工程を発注する */
  private async orderSubcontracts(day: Day) {
    const orders = await db.productionOrder.findMany({
      where: {
        status: "IN_PROGRESS",
        linksInventory: true,
        operations: { some: { isOutsourced: true, status: "PENDING" } },
      },
      include: {
        operations: {
          orderBy: { sequence: "asc" },
          include: { purchaseOrderLines: { where: { purchaseOrder: { status: { not: "CANCELLED" } } } } },
        },
      },
      orderBy: { number: "asc" },
    });
    for (const order of orders) {
      const next = order.operations.find((row) => row.status !== "COMPLETED");
      if (!next?.isOutsourced || next.purchaseOrderLines.length > 0) continue;
      const { id } = await purchasing.orderOperation(day.as("purchasing"), next.id);
      await this.request(day, id);
    }
  }

  private deliveryOf(day: Day, line: { id: string; dueDate: Date; item: object | null }) {
    const known = this.deliveries.get(line.id);
    if (known) return known;
    const { random, calendar, today } = day.world;
    const promised = toIsoDate(line.dueDate);
    const isMaterial = line.item !== null;
    const isSplit = isMaterial && random.chance(0.08);
    const isLate = !isSplit && random.chance(0.07);
    const delivery: Delivery = {
      // 分納では、納期より前に一部が届く
      on: calendar.shift(promised, isSplit ? -2 : isLate ? random.int(1, 3) : 0),
      isSplit,
      hasReject: isMaterial && random.chance(0.03),
    };
    // 直近の 1 件だけは、納期を過ぎても届いていないことにする
    if (isMaterial && !this.hasLateDelivery && promised >= calendar.shift(today, -4) && promised < today) {
      this.hasLateDelivery = true;
      delivery.on = calendar.shift(today, 2);
    }
    this.deliveries.set(line.id, delivery);
    return delivery;
  }

  private async receive(day: Day) {
    const { calendar, random } = day.world;
    const orders = await db.purchaseOrder.findMany({
      // 在庫と連動しない指示書のための発注は、JobShop が受け入れる
      where: {
        status: "ORDERED",
        NOT: [
          { productionOrder: { linksInventory: false } },
          { lines: { some: { operation: { productionOrder: { linksInventory: false } } } } },
        ],
      },
      include: { lines: { orderBy: { lineNumber: "asc" }, include: { item: { include: { material: true } } } } },
      orderBy: { number: "asc" },
    });
    for (const order of orders) {
      const arrived = order.lines.filter(
        (line) => line.receivedQuantity.lt(line.quantity) && this.deliveryOf(day, line).on <= day.date,
      );
      if (arrived.length === 0) continue;
      const lines = arrived.map((line) => {
        const { isSplit, hasReject } = this.deliveryOf(day, line);
        const remaining = toDecimal(line.quantity).sub(toDecimal(line.receivedQuantity));
        const lot = toDecimal(line.item?.material?.orderLot ?? 1);
        const first = remaining.mul("0.6").div(lot).floor().mul(lot);
        const delivered = isSplit && first.gt(0) ? first : remaining;
        const isRejected = hasReject && delivered.gt(lot);
        // 分納や返品の残りは、数日後に届く
        this.deliveries.set(line.id, { on: calendar.shift(day.date, isRejected ? 3 : 2), isSplit: false, hasReject: false });
        return {
          purchaseOrderLineId: line.id,
          deliveredQuantity: delivered.toString(),
          rejectedQuantity: isRejected ? lot.toString() : "0",
          rejectReason: isRejected ? random.pick(["表面にきずがある", "寸法が注文と違う", "さびが出ている"]) : "",
        };
      });
      await createGoodsReceipt(
        day.as("warehouse"),
        goodsReceiptSchema.parse({
          purchaseOrderId: order.id,
          orderVersion: order.version,
          warehouseId: day.world.warehouseId("MATERIAL"),
          receiptDate: day.date,
          deliveryNoteNumber: `D${random.int(10_000, 99_999)}`,
          notes: "",
          lines,
        }),
      );
    }
  }

  private async consume(day: Day) {
    if (day.daysAgo % 12 !== 0) return;
    const warehouseId = day.world.warehouseId("MATERIAL");
    for (const [code, quantity] of CONSUMPTION) {
      const item = await db.item.findUniqueOrThrow({
        where: { code },
        include: { stockBalances: { where: { warehouseId } } },
      });
      if (!item.stockBalances[0]?.quantity.gte(quantity)) continue;
      await adjustStock(day.as("warehouse"), {
        itemId: item.id,
        warehouseId,
        direction: "OUT",
        quantity,
        movedOn: day.date,
        reason: "現場での使用",
      });
    }
  }
}
