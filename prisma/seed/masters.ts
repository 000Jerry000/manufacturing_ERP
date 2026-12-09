import { expiryOf, statutoryGrants } from "@/features/attendance/leave-balance";
import { grantLeave, grantStatutoryLeave } from "@/features/attendance/leave-grant-service";
import { leaveGrantSchema } from "@/features/attendance/schema";
import { createCustomerSchema } from "@/features/customers/schema";
import { createCustomer, customerLifecycle } from "@/features/customers/service";
import { listDepartments, saveDepartments } from "@/features/departments/service";
import { createEmployeeSchema } from "@/features/employees/schema";
import { createEmployee, retireEmployee } from "@/features/employees/service";
import { materialLifecycle } from "@/features/items/lifecycle";
import { createMaterialSchema } from "@/features/materials/schema";
import { createMaterial } from "@/features/materials/service";
import { updateBom } from "@/features/products/bom-service";
import { bomSchema, createProductSchema } from "@/features/products/schema";
import { createProduct } from "@/features/products/service";
import { priorSaleSchema } from "@/features/prior-sales/schema";
import { createPriorSale } from "@/features/prior-sales/service";
import { createPatternSchema } from "@/features/schedules/schema";
import { createPattern } from "@/features/schedules/service";
import { createSupplierSchema } from "@/features/suppliers/schema";
import { createSupplier } from "@/features/suppliers/service";
import { toIsoDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { SEED_CONTEXT, forMissing, idsByCode, openingDate } from "./helpers";
import { CUSTOMERS, DEPARTMENTS, EMPLOYEES, MATERIALS, PRODUCTS, SUPPLIERS, WORK_PATTERNS } from "./master-data";

/** 画面からの登録と同じ検証・採番・監査ログを通すため、必ず Zod スキーマとサービスを使う */

const postalCodeOf = (code: string) => `000-${code.slice(-4)}`;

async function seedDepartments() {
  if ((await db.department.count()) > 0) return;
  await saveDepartments(SEED_CONTEXT, {
    departments: DEPARTMENTS.map((name) => ({ departmentId: "", name })),
  });
}

const seedPatterns = async () =>
  forMissing(WORK_PATTERNS, await db.workPattern.findMany(), async (row) =>
    createPattern(
      SEED_CONTEXT,
      createPatternSchema.parse({ ...row, breakMinutes: "60", sortOrder: String((WORK_PATTERNS.indexOf(row) + 1) * 10) }),
    ),
  );

async function seedEmployees() {
  const patternId = idsByCode(await db.workPattern.findMany());
  const departments = new Map((await listDepartments()).map((row) => [row.name, row.id]));
  await forMissing(EMPLOYEES, await db.employee.findMany(), async (row) => {
    const { department, employmentType = "REGULAR", account, retirementDate, workPattern, ...values } = row;
    const { id } = await createEmployee(
      SEED_CONTEXT,
      createEmployeeSchema.parse({
        ...values,
        departmentId: departments.get(department) ?? "",
        employmentType,
        workPatternId: workPattern ? patternId(workPattern) : "",
        email: account ?? "",
        phone: "",
        notes: "",
      }),
    );
    if (retirementDate) await retireEmployee(SEED_CONTEXT, id, retirementDate);
  });
}

/** 運用を始めた日に残っている有給休暇。それ以前に付与した分も、期限の前なら登録する */
async function seedLeaveGrants() {
  if ((await db.leaveGrant.count()) > 0) return;
  await grantStatutoryLeave(SEED_CONTEXT);
  const opening = openingDate();
  const partTimers = await db.employee.findMany({ where: { employmentType: "PART_TIME", retirementDate: null } });
  for (const employee of partTimers) {
    const grants = statutoryGrants(toIsoDate(employee.hireDate), opening).filter((row) => expiryOf(row.grantedOn) >= opening);
    for (const { grantedOn, days } of grants) {
      await grantLeave(
        SEED_CONTEXT,
        leaveGrantSchema.parse({
          employeeId: employee.id,
          grantedOn,
          days: String(days),
          notes: "週5日勤務のため、正社員と同じ日数",
        }),
      );
    }
  }
}

/** 取引を停止した得意先は、取引の履歴も登録するなら、その途中で停止する */
async function seedCustomers(withHistory: boolean) {
  const employeeId = idsByCode(await db.employee.findMany());
  await forMissing(CUSTOMERS, await db.customer.findMany(), async (row) => {
    const { terms, salesRep, isActive = true, ...values } = row;
    const [closingDay, paymentMonthOffset, paymentDay] = terms;
    const { id } = await createCustomer(
      SEED_CONTEXT,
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
    if (!isActive && !withHistory) await customerLifecycle.setActive(SEED_CONTEXT, id, false);
  });
}

async function seedSuppliers() {
  await forMissing(SUPPLIERS, await db.supplier.findMany(), async (row) => {
    const { terms, registrationNumber, ...values } = row;
    const [closingDay, paymentMonthOffset, paymentDay] = terms;
    await createSupplier(
      SEED_CONTEXT,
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
  const categoryId = idsByCode(await db.materialCategory.findMany());
  await forMissing(MATERIALS, await db.item.findMany(), async (row) => {
    const { category, supplier, isActive = true, ...values } = row;
    const { id } = await createMaterial(
      SEED_CONTEXT,
      createMaterialSchema.parse({
        ...values,
        reorderPoint: toDecimal(values.safetyStock).mul("1.2").ceil().toString(),
        categoryId: categoryId(category),
        defaultSupplierId: supplierId(supplier),
        notes: "",
      }),
    );
    if (!isActive) await materialLifecycle.setActive(SEED_CONTEXT, id, false);
  });
}

async function seedProducts() {
  const customerId = idsByCode(await db.customer.findMany());
  const categoryId = idsByCode(await db.productCategory.findMany());
  await forMissing(PRODUCTS, await db.item.findMany(), async (row) => {
    const { category, customer, bom, safetyStock = "0", ...values } = row;
    const { id } = await createProduct(
      SEED_CONTEXT,
      createProductSchema.parse({
        ...values,
        categoryId: categoryId(category),
        unit: category === "UNIT" ? "台" : "個",
        safetyStock,
        customerId: customer ? customerId(customer) : "",
        notes: "",
      }),
    );
    const itemId = idsByCode(await db.item.findMany());
    await updateBom(
      SEED_CONTEXT,
      id,
      1,
      bomSchema.parse({
        effectiveFrom: openingDate(),
        notes: "",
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

/** 月ごとの季節による増減(%)。1 月から並べる */
const SEASONAL_RATE = [88, 94, 112, 96, 90, 102, 97, 84, 106, 104, 110, 117];
const PRIOR_MONTHS = 26;

/** 運用を始める前の月ごとの売上。2 年度前の期首からと、始めた月の、それまでに受注していた分 */
async function seedPriorSales() {
  if ((await db.priorSale.count()) > 0) return;
  const opening = openingDate().slice(0, 7);
  for (let index = 0; index <= PRIOR_MONTHS; index += 1) {
    const month = addMonths(opening, index - PRIOR_MONTHS);
    const isOpening = index === PRIOR_MONTHS;
    // 1 か月に 0.35% ずつ伸び、原価率は 69% 前後で動く
    const base = toDecimal(51_500).mul(SEASONAL_RATE[Number(month.slice(5)) - 1]!).mul(10_000 + index * 35).div(10_000);
    const amount = base.mul(isOpening ? 62 : 100).div(10_000).round().mul(100);
    const cost = amount.mul(7_050 - (index % 5) * 40).div(1_000_000).round().mul(100);
    await createPriorSale(
      SEED_CONTEXT,
      priorSaleSchema.parse({
        month,
        amount: amount.toString(),
        cost: cost.toString(),
        notes: isOpening ? "このシステムを使い始める前に受注した分" : "",
      }),
    );
  }
}

export async function seedMasters({ withHistory }: { withHistory: boolean }) {
  await seedDepartments();
  await seedPatterns();
  await seedEmployees();
  await seedLeaveGrants();
  await seedCustomers(withHistory);
  await seedSuppliers();
  await seedMaterials();
  await seedProducts();
  await seedPriorSales();
}
