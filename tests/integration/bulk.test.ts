import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quotationSchema } from "@/features/quotations/schema";
import * as quotations from "@/features/quotations/service";
import { BULK_LIMIT, type BulkTarget } from "@/lib/bulk";
import type { Permission } from "@/lib/permissions";
import { addCalendarDays } from "@/lib/work-calendar";
import type { CurrentUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import { confirmSalesOrder, management, newCustomer, sales, ship, stockProduct, today } from "../support/flows";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/server/auth/session", () => ({
  getCurrentUser: async () => session.user,
  getRequestOrigin: async () => ({ ipAddress: null, userAgent: null }),
}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));

const { approveQuotationsAction } = await import("@/features/quotations/actions");
const { stopCustomersAction, resumeCustomersAction } = await import("@/features/customers/actions");
const { GET: exportShipments } = await import("@/app/(app)/shipments/export/route");
const { GET: exportCustomers } = await import("@/app/(app)/customers/export/route");
const { GET: exportAuditLogs } = await import("@/app/(app)/audit-logs/export/route");

const signIn = ({ actor }: typeof sales, permissions: Permission[]) => {
  session.user = {
    id: actor.id,
    name: actor.name,
    email: "t@arctech.example",
    employeeId: null,
    isAdmin: false,
    roleNames: [],
    mustChangePassword: false,
    permissions: new Set(permissions),
  };
};

const PRODUCT = "P00001";
const customer = await newCustomer();
const product = await itemByCode(PRODUCT);

async function pendingQuotation(context: typeof sales): Promise<BulkTarget> {
  const { id } = await quotations.createQuotation(
    context,
    quotationSchema.parse({
      customerId: customer.id,
      salesRepId: "",
      subject: "まとめての承認の試験",
      inquiryDate: "",
      inquiryNotes: "",
      issueDate: today,
      validUntil: addCalendarDays(today, 30),
      deliveryTerms: "",
      deliveryPlace: "",
      paymentTerms: "",
      notes: "",
      internalNotes: "",
      lines: [
        { itemId: product.id, name: "", specification: "", quantity: "1", unit: product.unit, unitPrice: "100", discountRate: "", taxRate: "10", dueDate: "", notes: "" },
      ],
    }),
  );
  await quotations.requestQuotationApproval(context, { id, version: 1 });
  return targetOf(id);
}

async function targetOf(id: string): Promise<BulkTarget> {
  const { version } = await db.quotation.findUniqueOrThrow({ where: { id }, select: { version: true } });
  return { id, version };
}

const statusOf = async ({ id }: BulkTarget) => (await db.quotation.findUniqueOrThrow({ where: { id } })).status;

describe("選んだ行をまとめて処理する", () => {
  beforeEach(() => signIn(management, ["quotations.view", "quotations.approve"]));

  it("できるものだけを処理し、できなかった理由を 1 件ずつ返す", async () => {
    const approvable = [await pendingQuotation(sales), await pendingQuotation(sales)];
    const own = await pendingQuotation(management);
    const stale = await pendingQuotation(sales);
    const result = await approveQuotationsAction({
      targets: [approvable[0]!, own, { ...stale, version: stale.version - 1 }, approvable[1]!],
    });

    expect(result).toEqual({
      ok: true,
      data: {
        succeeded: 2,
        failures: [
          { id: own.id, error: expect.stringContaining("自分が申請したもの") },
          { id: stale.id, error: expect.any(String) },
        ],
      },
    });
    expect(await Promise.all(approvable.map(statusOf))).toEqual(["APPROVED", "APPROVED"]);
    expect([await statusOf(own), await statusOf(stale)]).toEqual(["PENDING", "PENDING"]);
    // 監査ログは、1 件ずつ承認したときと同じように残る
    const logs = await db.auditLog.findMany({
      where: { entityId: { in: approvable.map(({ id }) => id) }, actorId: management.actor.id },
    });
    expect(logs.map((log) => log.entityId).toSorted()).toEqual(approvable.map(({ id }) => id).toSorted());
  });

  it("権限がなければ、1 件も処理しない", async () => {
    const target = await pendingQuotation(sales);
    signIn(management, ["quotations.view"]);
    expect((await approveQuotationsAction({ targets: [target] })).ok).toBe(false);
    expect(await statusOf(target)).toBe("PENDING");
  });

  it("対象がない、重複している、多すぎる入力は受け付けない", async () => {
    const target = await pendingQuotation(sales);
    const many = Array.from({ length: BULK_LIMIT + 1 }, () => ({ id: randomUUID(), version: 1 }));
    for (const targets of [[], [target, target], many]) {
      expect((await approveQuotationsAction({ targets })).ok).toBe(false);
    }
    expect(await statusOf(target)).toBe("PENDING");
  });

  it("マスタをまとめて停止し、再開する", async () => {
    signIn(sales, ["customers.view", "customers.edit"]);
    const rows = [await newCustomer(), await newCustomer()];
    const targets = async () =>
      db.customer.findMany({ where: { id: { in: rows.map(({ id }) => id) } }, select: { id: true, version: true } });
    const active = () => db.customer.count({ where: { id: { in: rows.map(({ id }) => id) }, isActive: true } });

    expect(await stopCustomersAction({ targets: await targets() })).toMatchObject({ ok: true, data: { succeeded: 2 } });
    expect(await active()).toBe(0);
    expect(await resumeCustomersAction({ targets: await targets() })).toMatchObject({ ok: true, data: { succeeded: 2 } });
    expect(await active()).toBe(2);
  });
});

describe("選んだ行だけを出力する", () => {
  const linesOf = async (response: Response) => {
    expect(response.status).toBe(200);
    return (await response.text()).trim().split("\r\n").slice(1);
  };

  it("マスタは、選んだ行だけにする", async () => {
    signIn(sales, ["customers.view"]);
    const [first, second] = [await newCustomer(), await newCustomer()];
    await newCustomer();
    const url = `http://localhost/customers/export?q=T-&ids=${first.id},${second.id}`;
    const lines = await linesOf(await exportCustomers(new Request(url)));
    expect(lines.map((line) => line.split(",")[0]).toSorted()).toEqual([first.code, second.code].toSorted());
  });

  it("明細を出力する伝票は、選んだ伝票のすべての明細にする", async () => {
    await stockProduct(PRODUCT);
    const order = await confirmSalesOrder(customer.id, [
      { product: PRODUCT, quantity: "2" },
      { product: PRODUCT, quantity: "3" },
    ]);
    const selected = await ship(order, ["1", "1"]);
    await ship(order, ["1", "1"]);
    signIn(sales, ["shipments.view"]);
    const { number } = await db.shipment.findUniqueOrThrow({ where: { id: selected.id } });
    const lines = await linesOf(await exportShipments(new Request(`http://localhost/shipments/export?ids=${selected.id}`)));
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.includes(number))).toBe(true);
  });

  it("監査ログは、選んだ行だけを読み込み、不正な ID は無視する", async () => {
    signIn(management, ["auditLogs.view"]);
    const log = await db.auditLog.findFirstOrThrow({ orderBy: { occurredAt: "desc" } });
    const lines = await linesOf(
      await exportAuditLogs(new Request(`http://localhost/audit-logs/export?ids=${log.id},' OR 1=1`)),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(log.summary);
  });
});
