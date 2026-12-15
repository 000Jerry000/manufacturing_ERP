import { customerLifecycle } from "@/features/customers/service";
import { quotationSchema } from "@/features/quotations/schema";
import * as quotations from "@/features/quotations/service";
import { salesOrderSchema } from "@/features/sales-orders/schema";
import * as orders from "@/features/sales-orders/service";
import { acceptShipment, createSalesDiscount, createSalesReturn } from "@/features/sales/service";
import { salesDiscountSchema, salesReturnSchema } from "@/features/sales/schema";
import { shipmentSchema } from "@/features/shipments/schema";
import { createShipment } from "@/features/shipments/service";
import { EMPTY_LINE } from "@/lib/document-lines";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { addCalendarDays } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { ORDERS, type OrderSeed, QUOTATIONS, type QuotationSeed } from "./scenario";
import type { Day } from "./world";

/** 標準の単価で見積もり、金額の大きい注文には値引を付ける */
const priceOf = (standardPrice: number, quantity: number) => {
  const amount = standardPrice * quantity;
  return { unitPrice: String(standardPrice), discountRate: amount >= 1_000_000 ? "5" : amount >= 600_000 ? "3" : "" };
};

type Adjustment = { after: number; reason: string } & (
  | { type: "RETURN"; quantity: string; isScrapped: boolean }
  | { type: "DISCOUNT"; amount: string }
);

/** 何件目の売上のあとに、返品と値引が起きるか */
const ADJUSTMENTS: Adjustment[] = [
  { after: 9, type: "RETURN", quantity: "3", isScrapped: true, reason: "輸送中の打痕" },
  { after: 14, type: "DISCOUNT", amount: "5000", reason: "端数の調整" },
  { after: 24, type: "RETURN", quantity: "5", isScrapped: false, reason: "数量の数え間違い" },
  { after: 31, type: "DISCOUNT", amount: "12000", reason: "納期の遅れに対する値引" },
];
const ADJUSTABLE_QUANTITY = 30;

/** 検収を待つ出荷を、1 件残しておく期間(稼働日) */
const KEEP_WAITING_DAYS = 20;

/** 営業の 1 日。見積と受注を登録し、届いた検収の連絡を処理する */
export class SalesDesk {
  /** 受注や見積の元データごとの、登録した見積の ID */
  private readonly quoted = new Map<OrderSeed | QuotationSeed, string>();
  private saleCount = 0;
  private readonly adjustments = [...ADJUSTMENTS];

  async run(day: Day) {
    await this.approveWaiting(day);
    for (const seed of QUOTATIONS) await this.followQuotation(day, seed);
    for (const seed of ORDERS) await this.followOrder(day, seed);
  }

  /** 前の日までに申請された見積と、与信の承認待ちになった受注 */
  private async approveWaiting(day: Day) {
    const [waiting, overLimit] = await Promise.all([
      db.quotation.findMany({ where: { status: "PENDING" }, orderBy: { number: "asc" } }),
      db.salesOrder.findMany({ where: { status: "PENDING" }, orderBy: { number: "asc" } }),
    ]);
    for (const row of waiting) await quotations.approveQuotation(day.as("management"), row);
    for (const row of overLimit) await orders.approveSalesOrder(day.as("management"), row);
  }

  private async createQuotation(
    day: Day,
    seed: { customer: string; subject: string; inquiry?: string; leadDays: number },
    lines: { product?: string; name?: string; quantity: number; unitPrice?: number }[],
  ) {
    const customer = await db.customer.findUniqueOrThrow({ where: { code: seed.customer } });
    const products = await db.product.findMany({
      where: { item: { code: { in: lines.flatMap((line) => line.product ?? []) } } },
      include: { item: true },
    });
    const { id } = await quotations.createQuotation(
      day.as("sales"),
      quotationSchema.parse({
        customerId: customer.id,
        salesRepId: customer.salesRepId ?? "",
        subject: seed.subject,
        inquiryDate: day.shift(-1),
        inquiryNotes: seed.inquiry ?? "",
        issueDate: day.date,
        validUntil: addCalendarDays(day.date, 30),
        deliveryTerms: `ご注文から約${Math.ceil(seed.leadDays / 5)}週間`,
        deliveryPlace: customer.address,
        paymentTerms: "貴社の支払条件による",
        notes: "",
        internalNotes: "",
        lines: lines.map((line) => {
          const product = products.find((row) => row.item.code === line.product);
          const standard = product?.standardPrice.toNumber() ?? 0;
          return {
            ...EMPTY_LINE,
            itemId: product?.itemId ?? "",
            name: line.name ?? "",
            specification: product ? `図番 ${product.drawingNumber}` : "",
            quantity: String(line.quantity),
            ...(line.unitPrice ? { unitPrice: String(line.unitPrice) } : priceOf(standard, line.quantity)),
          };
        }),
      }),
    );
    return id;
  }

  private async target(id: string) {
    const { version } = await db.quotation.findUniqueOrThrow({ where: { id } });
    return { id, version };
  }

  private async followQuotation(day: Day, seed: QuotationSeed) {
    if (day.daysAgo === seed.day) {
      const id = await this.createQuotation(day, { ...seed, leadDays: 25 }, seed.lines);
      this.quoted.set(seed, id);
      if (seed.outcome === "DRAFT") return;
      await quotations.requestQuotationApproval(day.as("sales"), await this.target(id));
      if (seed.outcome === "REJECTED") {
        await quotations.rejectQuotation(day.as("management"), await this.target(id), seed.reason);
      }
      return;
    }
    const id = this.quoted.get(seed);
    if (!id) return;
    const isSubmitted = seed.outcome === "SUBMITTED" || seed.outcome === "LOST";
    if (isSubmitted && day.daysAgo === seed.day - 1) {
      await quotations.submitQuotation(day.as("sales"), await this.target(id), day.date);
    }
    if (seed.outcome === "LOST" && day.daysAgo === seed.day - seed.after) {
      await quotations.loseQuotation(day.as("sales"), await this.target(id), seed.reason);
      if (seed.endsTrading) {
        const customer = await db.customer.findUniqueOrThrow({ where: { code: seed.customer } });
        await customerLifecycle.setActive(day.as("sales"), customer.id, false);
      }
    }
  }

  private async followOrder(day: Day, seed: OrderSeed) {
    const customer = await db.customer.findUniqueOrThrow({ where: { code: seed.customer } });
    const products = await db.product.findMany({
      where: { item: { code: { in: seed.lines.map(([code]) => code) } } },
      include: { item: true },
    });
    const productOf = (code: string) => products.find((row) => row.item.code === code)!;
    const name = productOf(seed.lines[0]![0]).item.name;

    if (seed.quoted && day.daysAgo === seed.day + seed.quoted) {
      const id = await this.createQuotation(
        day,
        { customer: seed.customer, subject: seed.subject ?? name, leadDays: seed.lines[0]![2] },
        seed.lines.map(([product, quantity]) => ({ product, quantity })),
      );
      this.quoted.set(seed, id);
      await quotations.requestQuotationApproval(day.as("sales"), await this.target(id));
    }
    const quotationId = this.quoted.get(seed);
    if (quotationId && day.daysAgo === seed.day + seed.quoted! - 1) {
      await quotations.submitQuotation(day.as("sales"), await this.target(quotationId), day.date);
    }
    if (day.daysAgo !== seed.day) return;

    const month = Number(day.shift(seed.lines[0]![2]).slice(5, 7));
    const { id } = await orders.createSalesOrder(
      day.as("sales"),
      salesOrderSchema.parse({
        customerId: customer.id,
        quotationId: quotationId ?? "",
        customerOrderNumber: `${seed.customer.slice(-2)}-${day.world.random.int(100_000, 999_999)}`,
        salesRepId: customer.salesRepId ?? "",
        subject: seed.subject ?? `${name} ${month}月納入分`,
        orderDate: day.date,
        deliveryPlace: customer.address,
        notes: "",
        internalNotes: "",
        lines: seed.lines.map(([code, quantity, leadDays]) => {
          const product = productOf(code);
          return {
            ...EMPTY_LINE,
            itemId: product.itemId,
            specification: `図番 ${product.drawingNumber}`,
            quantity: String(quantity),
            ...priceOf(product.standardPrice.toNumber(), quantity),
            dueDate: day.shift(leadDays),
          };
        }),
      }),
    );
    if (seed.outcome === "DRAFT") return;
    await orders.confirmSalesOrder(day.as("sales"), { id, version: 1 });
    if (seed.outcome === "CANCELLED") {
      const { version } = await db.salesOrder.findUniqueOrThrow({ where: { id } });
      await orders.cancelSalesOrder(day.as("sales"), { id, version }, "先方の生産計画の見直しにより不要になったため");
    }
  }

  /** 倉庫の出荷。納期の前日までに、そろった分を出荷する */
  async ship(day: Day) {
    const warehouseId = day.world.warehouseId("PRODUCT");
    const [rows, balances] = await Promise.all([
      db.salesOrder.findMany({
        where: {
          status: "CONFIRMED",
          linksInventory: true,
          lines: { some: { dueDate: { lte: fromIsoDate(day.shift(1)) } } },
        },
        include: { customer: true, lines: { orderBy: { lineNumber: "asc" } } },
        orderBy: { number: "asc" },
      }),
      db.stockBalance.findMany({ where: { warehouseId } }),
    ]);
    const stock = new Map(balances.map((row) => [row.itemId, row.quantity.toNumber()]));
    for (const order of rows) {
      const lines = order.lines.map((line) => {
        const remaining = line.quantity.sub(line.shippedQuantity).toNumber();
        const dueDate = toIsoDate(line.dueDate);
        const onHand = stock.get(line.itemId) ?? 0;
        if (remaining === 0 || dueDate > day.shift(1)) return { line, quantity: 0 };
        // 納期を迎えても足りないときは、ある分だけを先に送る
        const isPartial = onHand < remaining && dueDate <= day.date && onHand >= remaining * 0.3;
        const quantity = onHand >= remaining ? remaining : isPartial ? Math.floor(onHand) : 0;
        stock.set(line.itemId, onHand - quantity);
        return { line, quantity };
      });
      if (lines.every((row) => row.quantity === 0)) continue;
      await createShipment(
        day.as("warehouse"),
        shipmentSchema.parse({
          salesOrderId: order.id,
          orderVersion: order.version,
          warehouseId,
          shippedOn: day.date,
          deliveryPlace: order.deliveryPlace,
          carrier: day.world.random.pick(["みらい架空運輸", "アズマノ急送"]),
          trackingNumber: String(day.world.random.int(1_000_000_000, 9_999_999_999)),
          notes: "",
          reservedReason: "",
          lines: lines.map(({ line, quantity }) => ({ salesOrderLineId: line.id, quantity: quantity ? String(quantity) : "" })),
        }),
      );
      await this.adjustSale(day, order.id);
    }
  }

  /** 検収基準の得意先から、出荷して数日後に検収の連絡が届く。最後の出荷の連絡は、まだ届いていない */
  async accept(day: Day) {
    const waiting = await db.shipment.findMany({
      where: { recognition: "ACCEPTANCE", acceptedOn: null, cancelledAt: null },
      orderBy: { number: "asc" },
    });
    const kept = day.daysAgo <= KEEP_WAITING_DAYS ? waiting.at(-1) : undefined;
    for (const row of waiting) {
      if (row === kept || row.shippedOn > fromIsoDate(day.shift(-4))) continue;
      await acceptShipment(day.as("accounting"), { id: row.id, version: row.version, acceptedOn: day.date });
    }
  }

  /** 返品と値引。決まった件数の売上のあと、数量に余裕のある売上で起きる */
  private async adjustSale(day: Day, salesOrderId: string) {
    const sale = await db.sale.findFirst({
      where: { salesOrderId, type: "SALE", reversesId: null },
      orderBy: { number: "desc" },
      include: { lines: true },
    });
    if (!sale) return;
    this.saleCount += 1;
    const line = sale.lines[0]!;
    const [next] = this.adjustments;
    // 分けて出荷した残りなど、数の少ない売上では起こさない
    if (!next || this.saleCount < next.after || line.quantity.lt(ADJUSTABLE_QUANTITY)) return;
    this.adjustments.shift();
    const common = { originalId: sale.id, salesDate: day.date, reason: next.reason };
    if (next.type === "RETURN") {
      const warehouseId = next.isScrapped ? "SCRAP" : day.world.warehouseId("PRODUCT");
      const lines = [{ saleLineId: line.id, quantity: next.quantity }];
      await createSalesReturn(day.as("accounting"), salesReturnSchema.parse({ ...common, warehouseId, lines }));
    } else {
      await createSalesDiscount(
        day.as("accounting"),
        salesDiscountSchema.parse({ ...common, amount: next.amount, taxRate: "10" }),
      );
    }
  }
}
