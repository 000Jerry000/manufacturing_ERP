import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { purchaseOrderSchema } from "@/features/purchase-orders/schema";
import * as purchasing from "@/features/purchase-orders/service";
import { ACTION_LABELS, ALL_PERMISSIONS, MODULES } from "@/lib/permissions";
import { db } from "@/server/db";
import { itemByCode } from "../support/actors";
import {
  buyer,
  confirmSalesOrder,
  newCustomer,
  productWarehouse,
  purchaseTarget,
  stockProduct,
  today,
} from "../support/flows";

/** 業務サービスを通さずに変更しようとしても、データベースの制約で守られることを確かめる */

afterAll(() => db.$disconnect());

describe("権限", () => {
  it("権限の表は、プログラムの権限の一覧と同じ", async () => {
    const rows = await db.permission.findMany();
    expect(rows.map((row) => row.code).toSorted()).toEqual([...ALL_PERMISSIONS].toSorted());
    for (const row of rows) {
      expect(`${row.module}.${row.action}`).toBe(row.code);
      const label = MODULES[row.module as keyof typeof MODULES].label;
      expect(row.name, row.code).toBe(`${label}(${ACTION_LABELS[row.action as keyof typeof ACTION_LABELS]})`);
    }
  });

  it("一覧にない権限は、ロールに付けられない", async () => {
    const role = await db.role.findFirstOrThrow({ where: { code: "SALES" } });
    await expect(db.rolePermission.create({ data: { roleId: role.id, permission: "unknown.view" } })).rejects.toThrow(
      "role_permissions_permission_fkey",
    );
  });
});

describe("在庫と入出庫", () => {
  beforeAll(() => stockProduct("P00019"));

  it("入出庫を記録せずに、在庫数を変えられない", async () => {
    const { id: itemId } = await itemByCode("P00019");
    const key = { itemId_warehouseId: { itemId, warehouseId: productWarehouse.id } };
    const before = await db.stockBalance.findUniqueOrThrow({ where: key });
    const refused = "入出庫の台帳と一致しません";
    const addToBalance = () => db.stockBalance.update({ where: key, data: { quantity: { increment: 1 } } });
    const addToItem = () => db.itemStock.update({ where: { itemId }, data: { quantity: { increment: 1 } } });
    await expect(addToBalance()).rejects.toThrow(refused);
    await expect(addToItem()).rejects.toThrow(refused);
    // 倉庫と品目の合計を両方とも変えて、つじつまを合わせても認めない
    await expect(db.$transaction([addToBalance(), addToItem()])).rejects.toThrow(refused);
    expect(String((await db.stockBalance.findUniqueOrThrow({ where: key })).quantity)).toBe(String(before.quantity));
  });
});

describe("伝票の削除", () => {
  it("伝票を削除しても、明細は一緒に消えない", async () => {
    const customer = await newCustomer();
    const { orderId } = await confirmSalesOrder(customer.id, [{ product: "P00019", quantity: "1" }]);
    await expect(db.salesOrder.delete({ where: { id: orderId } })).rejects.toThrow("sales_order_lines");
    expect(await db.salesOrderLine.count({ where: { salesOrderId: orderId } })).toBe(1);
  });

  it("作成中の発注は、業務サービスで明細ごと削除できる", async () => {
    const material = await db.material.findFirstOrThrow({
      where: { defaultSupplierId: { not: null }, item: { isActive: true } },
      include: { item: true },
    });
    const { id } = await purchasing.createPurchaseOrder(
      buyer,
      purchaseOrderSchema.parse({
        supplierId: material.defaultSupplierId,
        type: "MATERIAL",
        orderDate: today,
        deliveryPlace: "",
        notes: "",
        internalNotes: "",
        lines: [
          {
            itemId: material.itemId,
            operationId: "",
            name: "",
            specification: "",
            quantity: "1",
            unit: material.item.unit,
            unitPrice: "100",
            taxRate: "10",
            dueDate: today,
            notes: "",
          },
        ],
      }),
    );
    await purchasing.removePurchaseOrder(buyer, await purchaseTarget(id));
    expect(await db.purchaseOrder.findUnique({ where: { id } })).toBeNull();
    expect(await db.purchaseOrderLine.count({ where: { purchaseOrderId: id } })).toBe(0);
  });
});
