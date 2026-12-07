import { createCustomerSchema } from "@/features/customers/schema";
import { createCustomer, customerLifecycle } from "@/features/customers/service";
import { listDepartments, saveDepartments } from "@/features/departments/service";
import { createEmployeeSchema } from "@/features/employees/schema";
import { createEmployee, retireEmployee } from "@/features/employees/service";
import { materialLifecycle } from "@/features/items/lifecycle";
import { createMaterialSchema } from "@/features/materials/schema";
import { createMaterial } from "@/features/materials/service";
import { bomSchema, createProductSchema } from "@/features/products/schema";
import { createProduct, updateBom } from "@/features/products/service";
import { createSupplierSchema } from "@/features/suppliers/schema";
import { createSupplier } from "@/features/suppliers/service";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import { CUSTOMERS, DEPARTMENTS, EMPLOYEES, MATERIALS, PRODUCTS, SUPPLIERS } from "./master-data";

/** 画面からの登録と同じ検証・採番・監査ログを通すため、必ず Zod スキーマとサービスを使う */

const postalCodeOf = (code: string) => `000-${code.slice(-4)}`;

/** 登録済みのコードを除き、未登録のものだけを処理する */
async function forMissing<Row extends { code: string }>(
  rows: Row[],
  existing: { code: string }[],
  create: (row: Row) => Promise<unknown>,
) {
  const codes = new Set(existing.map((row) => row.code));
  for (const row of rows) {
    if (!codes.has(row.code)) await create(row);
  }
}

const idsByCode = (rows: { id: string; code: string }[]) => {
  const map = new Map(rows.map((row) => [row.code, row.id]));
  return (code: string) => {
    const id = map.get(code);
    if (!id) throw new Error(`初期データの参照先が見つかりません: ${code}`);
    return id;
  };
};

async function seedDepartments() {
  if ((await db.department.count()) > 0) return;
  await saveDepartments(SYSTEM_CONTEXT, {
    departments: DEPARTMENTS.map((name) => ({ departmentId: "", name })),
  });
}

async function seedEmployees() {
  const departments = new Map((await listDepartments()).map((row) => [row.name, row.id]));
  await forMissing(EMPLOYEES, await db.employee.findMany(), async (row) => {
    const { department, employmentType = "REGULAR", account, retirementDate, ...values } = row;
    const { id } = await createEmployee(
      SYSTEM_CONTEXT,
      createEmployeeSchema.parse({
        ...values,
        departmentId: departments.get(department) ?? "",
        employmentType,
        email: account ?? "",
        phone: "",
        notes: "",
      }),
    );
    if (retirementDate) await retireEmployee(SYSTEM_CONTEXT, id, retirementDate);
  });
}

async function seedCustomers() {
  const employeeId = idsByCode(await db.employee.findMany());
  await forMissing(CUSTOMERS, await db.customer.findMany(), async (row) => {
    const { terms, salesRep, isActive = true, ...values } = row;
    const [closingDay, paymentMonthOffset, paymentDay] = terms;
    const { id } = await createCustomer(
      SYSTEM_CONTEXT,
      createCustomerSchema.parse({
        taxRounding: "FLOOR",
        salesRecognition: "SHIPMENT",
        notes: "",
        ...values,
        postalCode: postalCodeOf(row.code),
        fax: "",
        salesRepId: employeeId(salesRep),
        closingDay,
        paymentMonthOffset,
        paymentDay,
      }),
    );
    if (!isActive) await customerLifecycle.setActive(SYSTEM_CONTEXT, id, false);
  });
}

async function seedSuppliers() {
  await forMissing(SUPPLIERS, await db.supplier.findMany(), async (row) => {
    const { terms, registrationNumber, ...values } = row;
    const [closingDay, paymentMonthOffset, paymentDay] = terms;
    await createSupplier(
      SYSTEM_CONTEXT,
      createSupplierSchema.parse({
        notes: "",
        ...values,
        postalCode: postalCodeOf(row.code).replace("000-0", "000-2"),
        fax: "",
        contactDepartment: "営業部",
        invoiceRegistrationNumber: registrationNumber,
        closingDay,
        paymentMonthOffset,
        paymentDay,
      }),
    );
  });
}

async function seedMaterials() {
  const supplierId = idsByCode(await db.supplier.findMany());
  await forMissing(MATERIALS, await db.item.findMany(), async (row) => {
    const { supplier, isActive = true, ...values } = row;
    const { id } = await createMaterial(
      SYSTEM_CONTEXT,
      createMaterialSchema.parse({ ...values, defaultSupplierId: supplierId(supplier), notes: "" }),
    );
    if (!isActive) await materialLifecycle.setActive(SYSTEM_CONTEXT, id, false);
  });
}

async function seedProducts() {
  const customerId = idsByCode(await db.customer.findMany());
  await forMissing(PRODUCTS, await db.item.findMany(), async (row) => {
    const { customer, bom, safetyStock = "0", ...values } = row;
    const { id } = await createProduct(
      SYSTEM_CONTEXT,
      createProductSchema.parse({
        ...values,
        unit: row.category === "UNIT" ? "台" : "個",
        safetyStock,
        customerId: customer ? customerId(customer) : "",
        notes: "",
      }),
    );
    const itemId = idsByCode(await db.item.findMany());
    await updateBom(
      SYSTEM_CONTEXT,
      id,
      1,
      bomSchema.parse({
        lines: bom.map(([component, quantity, lossRate]) => ({
          componentItemId: itemId(component),
          quantity,
          lossRate,
          notes: "",
        })),
      }),
    );
  });
}

export async function seedMasters() {
  await seedDepartments();
  await seedEmployees();
  await seedCustomers();
  await seedSuppliers();
  await seedMaterials();
  await seedProducts();
}
