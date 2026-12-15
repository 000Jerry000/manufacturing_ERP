import { afterAll, describe, expect, it } from "vitest";
import { createCategorySchema } from "@/features/categories/schema";
import { productCategories } from "@/features/categories/service";
import { createCustomerSchema, updateCustomerSchema } from "@/features/customers/schema";
import { createCustomer, customerLifecycle, updateCustomer } from "@/features/customers/service";
import { listDepartments, saveDepartments } from "@/features/departments/service";
import { createEmployeeSchema } from "@/features/employees/schema";
import {
  createEmployee,
  reinstateEmployee,
  removeEmployee,
  retireEmployee,
} from "@/features/employees/service";
import { materialLifecycle, productLifecycle } from "@/features/items/lifecycle";
import { createMaterialSchema, updateMaterialSchema } from "@/features/materials/schema";
import { createMaterial, updateMaterial } from "@/features/materials/service";
import { updateProcess } from "@/features/processes/service";
import { updateBom } from "@/features/products/bom-service";
import { createProductSchema } from "@/features/products/schema";
import { listWhereUsed } from "@/features/products/queries";
import { createProduct, updateProduct } from "@/features/products/service";
import { createUser, setUserActive, updateUser } from "@/features/users/service";
import { businessToday } from "@/lib/format";
import { type Actor, SYSTEM_CONTEXT, type ServiceContext } from "@/server/context";
import { db } from "@/server/db";

afterAll(() => db.$disconnect());

const steel = await db.materialCategory.findUniqueOrThrow({ where: { code: "STEEL" } });
const precisionPart = await db.productCategory.findUniqueOrThrow({ where: { code: "PRECISION_PART" } });

const customerValues = {
  code: "",
  name: "株式会社テスト商事",
  nameKana: "テストショウジ",
  postalCode: "000-0000",
  address: "東京都架空区 1-1",
  phone: "03-0000-0000",
  fax: "",
  email: "",
  contactDepartment: "",
  contactName: "",
  salesRepId: "",
  closingDay: "31",
  paymentMonthOffset: "1",
  paymentDay: "31",
  taxRounding: "FLOOR",
  salesRecognition: "SHIPMENT",
  creditLimit: "1,000,000",
  notes: "",
} as const;

const customerInput = (overrides: Partial<Record<keyof typeof customerValues, string>> = {}) =>
  createCustomerSchema.parse({ ...customerValues, ...overrides });

const changeCustomer = (id: string, overrides: Parameters<typeof customerInput>[0]) => {
  const input = updateCustomerSchema.parse({ id, version: 1, values: { ...customerValues, ...overrides } });
  return updateCustomer(SYSTEM_CONTEXT, input.id, input.version, input.values);
};

const materialInput = {
  name: "試験材料",
  categoryId: steel.id,
  grade: "S45C",
  dimensions: "",
  unit: "kg",
  standardCost: "100",
  orderLot: "1",
  safetyStock: "0",
  reorderPoint: "0",
  leadTimeDays: "1",
  defaultSupplierId: "",
  notes: "",
};

const newMaterial = (code = "") => createMaterial(SYSTEM_CONTEXT, createMaterialSchema.parse({ ...materialInput, code }));

const productInput = (categoryId = precisionPart.id) =>
  createProductSchema.parse({
    code: "",
    name: "試験製品",
    categoryId,
    drawingNumber: "",
    revision: "",
    customerId: "",
    unit: "個",
    standardPrice: "0",
    standardCost: "0",
    safetyStock: "0",
    leadTimeDays: "1",
    notes: "",
  });
const newProduct = () => createProduct(SYSTEM_CONTEXT, productInput());

const versionOf = async (id: string) => (await db.item.findUniqueOrThrow({ where: { id } })).version;

const setBom = async (productId: string, componentIds: string[], quantity = "1", effectiveFrom = businessToday()) =>
  updateBom(SYSTEM_CONTEXT, productId, await versionOf(productId), {
    effectiveFrom,
    notes: "",
    lines: componentIds.map((componentItemId) => ({ componentItemId, quantity, lossRate: "0", notes: "" })),
  });

const newEmployee = async (hireDate = "2020-04-01") => {
  const [department] = await listDepartments();
  return createEmployee(
    SYSTEM_CONTEXT,
    createEmployeeSchema.parse({
      code: "",
      name: "試験 花子",
      nameKana: "シケン ハナコ",
      departmentId: department!.id,
      position: "",
      employmentType: "REGULAR",
      workPatternId: "NONE",
      hireDate,
      email: "",
      phone: "",
      notes: "",
    }),
  );
};

let sequence = 0;
const newAccount = async (employeeId: string | null, roleCode: "SALES" | "ADMIN" = "SALES") => {
  const values = {
    name: "試験 花子",
    nameKana: "シケン ハナコ",
    email: `master-${Date.now()}-${sequence++}@arctech.example`,
    employeeId,
    roleCodes: [roleCode],
  };
  const { id } = await createUser(SYSTEM_CONTEXT, values, { password: "Password-12345" });
  return { id, values };
};

const contextOf = (isAdmin: boolean): ServiceContext => ({
  // 監査ログの操作者は外部キーのため、実在する利用者の ID を使う
  ...SYSTEM_CONTEXT,
  actor: { id: hrUser.id, name: hrUser.name, isAdmin, permissions: new Set() } satisfies Actor,
});
const hrUser = await db.user.findUniqueOrThrow({ where: { email: "hr@arctech.example" } });

describe("初期データ", () => {
  it("要件の件数以上を登録し、デモ用の利用者を社員にひも付ける", async () => {
    expect(await db.customer.count()).toBeGreaterThanOrEqual(15);
    expect(await db.supplier.count()).toBeGreaterThanOrEqual(10);
    expect(await db.product.count()).toBeGreaterThanOrEqual(30);
    expect(await db.material.count()).toBeGreaterThanOrEqual(40);
    expect(await db.employee.count()).toBeGreaterThanOrEqual(20);
    expect(hrUser.employeeId).not.toBeNull();
  });
});

describe("採番", () => {
  it("使用済みのコードを飛ばして採番する", async () => {
    const { code } = await createCustomer(SYSTEM_CONTEXT, customerInput());
    const next = `C${String(Number(code.slice(1)) + 1).padStart(4, "0")}`;
    await createCustomer(SYSTEM_CONTEXT, customerInput({ code: next }));
    const after = await createCustomer(SYSTEM_CONTEXT, customerInput());
    expect(Number(after.code.slice(1))).toBe(Number(code.slice(1)) + 2);
  });

  it("同時に登録しても重複しない", async () => {
    const created = await Promise.all(Array.from({ length: 8 }, () => newMaterial()));
    expect(new Set(created.map((row) => row.code)).size).toBe(8);
  });

  it("重複したコードは入力項目のエラーにし、製品と材料でも重複を認めない", async () => {
    await expect(createCustomer(SYSTEM_CONTEXT, customerInput({ code: "C0001" }))).rejects.toMatchObject({
      fieldErrors: { code: "このコードは既に使われています。" },
    });
    await expect(newMaterial("P00001")).rejects.toThrow("このコードは既に使われています");
  });
});

describe("得意先の変更・停止・削除", () => {
  it("変更した項目だけを監査ログに残す", async () => {
    const { id } = await createCustomer(SYSTEM_CONTEXT, customerInput());
    await changeCustomer(id, { creditLimit: "2,500,000" });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "UPDATE" } });
    expect(Object.keys(log.changes as object)).toEqual([expect.stringContaining("与信限度額")]);
  });

  it("ほかの利用者が先に更新していたら、上書きしない", async () => {
    const { id } = await createCustomer(SYSTEM_CONTEXT, customerInput());
    const results = await Promise.allSettled([
      changeCustomer(id, { name: "先" }),
      changeCustomer(id, { name: "後" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await db.customer.findUniqueOrThrow({ where: { id } })).version).toBe(2);
  });

  it("使われている得意先は削除できず、停止はできる", async () => {
    const used = await db.customer.findFirstOrThrow({ where: { products: { some: {} } } });
    await expect(customerLifecycle.remove(SYSTEM_CONTEXT, used.id)).rejects.toThrow("削除できません");

    const { id } = await createCustomer(SYSTEM_CONTEXT, customerInput());
    await customerLifecycle.setActive(SYSTEM_CONTEXT, id, false);
    expect((await db.customer.findUniqueOrThrow({ where: { id } })).isActive).toBe(false);
    await customerLifecycle.remove(SYSTEM_CONTEXT, id);
    expect(await db.customer.findUnique({ where: { id } })).toBeNull();
    expect(await db.auditLog.count({ where: { entityId: id } })).toBe(3);
  });
});

describe("製品と材料", () => {
  it("製品用の操作で、材料を削除・停止できない", async () => {
    const { id } = await newMaterial();
    await expect(productLifecycle.remove(SYSTEM_CONTEXT, id)).rejects.toThrow("見つかりません");
    await expect(productLifecycle.setActive(SYSTEM_CONTEXT, id, false)).rejects.toThrow("見つかりません");
  });

  it("DB の制約で、材料の品目に製品の情報を付けられない", async () => {
    const { id } = await newMaterial();
    await expect(db.product.create({ data: { itemId: id, categoryId: precisionPart.id } })).rejects.toThrow();
    await expect(
      db.product.create({ data: { itemId: id, itemType: "MATERIAL", categoryId: precisionPart.id } }),
    ).rejects.toThrow();
  });

  it("部品構成を変えると新しい版になり、前の版と、追加・変更・削除の記録を残す", async () => {
    const [product, first, second] = await Promise.all([newProduct(), newMaterial(), newMaterial()]);
    await setBom(product.id, [first.id]);
    await setBom(product.id, [second.id], "2.5");
    const version = await versionOf(product.id);
    await setBom(product.id, [second.id], "2.50");
    expect(await versionOf(product.id), "内容が同じなら、新しい版を作らない").toBe(version);

    const boms = await db.bom.findMany({
      where: { productId: product.id },
      include: { lines: true },
      orderBy: { revision: "asc" },
    });
    expect(
      boms.map((bom) => [bom.revision, bom.lines.map((line) => [line.componentItemId, String(line.quantity)])]),
    ).toEqual([
      [1, [[first.id, "1"]]],
      [2, [[second.id, "2.5"]]],
    ]);
    expect(await listWhereUsed(first.id), "使用中でない版は、使用先に含めない").toEqual([]);
    expect((await listWhereUsed(second.id)).map((row) => row.product.itemId)).toEqual([product.id]);

    const log = await db.auditLog.findFirstOrThrow({
      where: { entityId: product.id, action: "UPDATE" },
      orderBy: { id: "desc" },
    });
    expect(log.changes).toEqual({
      [`${first.code} 試験材料`]: { before: "1kg", after: "" },
      [`${second.code} 試験材料`]: { before: "", after: "2.5kg" },
    });
  });

  it("構成が循環する登録を、離れた階層でも防ぐ", async () => {
    const [a, b, c] = await Promise.all([newProduct(), newProduct(), newProduct()]);
    await setBom(a.id, [b.id]);
    await setBom(b.id, [c.id]);
    await expect(setBom(c.id, [a.id])).rejects.toThrow("この製品自身が含まれてしまう");
    await expect(setBom(a.id, [a.id])).rejects.toThrow("この製品自身が含まれてしまう");
    // 前の版の構成は、循環に数えない
    await setBom(b.id, []);
    await setBom(c.id, [a.id]);
  });

  it("別々の製品を同時に変更しても、循環はできない", async () => {
    const [a, b] = await Promise.all([newProduct(), newProduct()]);
    const results = await Promise.allSettled([setBom(a.id, [b.id]), setBom(b.id, [a.id])]);
    expect(results.map((result) => result.status).toSorted()).toEqual(["fulfilled", "rejected"]);
  });

  it("停止中の部材は新しく追加できないが、登録済みの行は残せる", async () => {
    const [product, other, material] = await Promise.all([newProduct(), newProduct(), newMaterial()]);
    await setBom(product.id, [material.id]);
    await materialLifecycle.setActive(SYSTEM_CONTEXT, material.id, false);
    await setBom(product.id, [material.id], "3");
    await expect(setBom(other.id, [material.id])).rejects.toMatchObject({
      fieldErrors: { "lines.0.componentItemId": "使用停止の品目は、新しく追加できません" },
    });
  });

  it("入出庫や伝票、部品構成で使った品目は、単位を変更できない", async () => {
    const [product, material] = await Promise.all([newProduct(), newMaterial()]);
    const materialValues = (unit: string) =>
      updateMaterialSchema.parse({
        id: material.id,
        version: 1,
        values: { ...materialInput, unit },
      });
    // まだ使っていなければ変更できる
    const first = materialValues("本");
    await updateMaterial(SYSTEM_CONTEXT, first.id, first.version, first.values);
    await setBom(product.id, [material.id]);
    const second = materialValues("kg");
    await expect(
      updateMaterial(SYSTEM_CONTEXT, second.id, await versionOf(material.id), second.values),
    ).rejects.toThrow("単位(本)を変更できません");
    // 単位以外は変更できる
    const renamed = updateMaterialSchema.parse({
      id: material.id,
      version: 1,
      values: { ...materialInput, unit: "本", name: "改名した材料" },
    });
    await updateMaterial(SYSTEM_CONTEXT, renamed.id, await versionOf(material.id), renamed.values);
    await productLifecycle.remove(SYSTEM_CONTEXT, product.id);
    await materialLifecycle.remove(SYSTEM_CONTEXT, material.id);
  });

  it("使用中の工程順序で使う工程は、社内と外注を切り替えられない", async () => {
    const process = await db.process.findUniqueOrThrow({ where: { code: "OP020" } });
    const values = {
      name: process.name,
      type: "OUTSOURCED" as const,
      supplierId: null,
      quoteRate: "0",
      dailyCapacityMinutes: process.dailyCapacityMinutes,
      sortOrder: process.sortOrder,
      notes: process.notes,
    };
    await expect(updateProcess(SYSTEM_CONTEXT, process.id, process.version, values)).rejects.toThrow(
      "社内と外注を切り替えられません",
    );
    // 区分を変えなければ、ほかの項目は変更できる
    await updateProcess(SYSTEM_CONTEXT, process.id, process.version, { ...values, type: "INTERNAL" });
  });

  it("構成に使われている材料は削除できない", async () => {
    const [product, material] = await Promise.all([newProduct(), newMaterial()]);
    await setBom(product.id, [material.id]);
    await expect(materialLifecycle.remove(SYSTEM_CONTEXT, material.id)).rejects.toThrow("削除できません");
    await productLifecycle.remove(SYSTEM_CONTEXT, product.id);
    await materialLifecycle.remove(SYSTEM_CONTEXT, material.id);
  });
});

describe("品目の区分", () => {
  const newCategory = (code: string, name: string) =>
    productCategories.create(SYSTEM_CONTEXT, createCategorySchema.parse({ code, name, sortOrder: "900" }));

  it("コードと名前は重複できず、使っている区分は削除できない", async () => {
    const { id } = await newCategory("test-1", "試験区分");
    expect(await db.productCategory.findUniqueOrThrow({ where: { id } })).toMatchObject({ code: "TEST-1", version: 1 });
    // 一覧の絞り込みで「すべて」を表す値とは区別する
    expect(createCategorySchema.safeParse({ code: "all", name: "すべて", sortOrder: "1" }).success).toBe(false);
    await expect(newCategory("TEST-1", "別の名前")).rejects.toMatchObject({ fieldErrors: { code: expect.any(String) } });
    await expect(newCategory("TEST-2", "試験区分")).rejects.toMatchObject({ fieldErrors: { name: expect.any(String) } });

    await productCategories.update(SYSTEM_CONTEXT, id, 1, { name: "試験区分(改)", sortOrder: 910 });
    await expect(
      productCategories.update(SYSTEM_CONTEXT, id, 1, { name: "古い画面", sortOrder: 910 }),
    ).rejects.toThrow("ほかの利用者");
    const product = await createProduct(SYSTEM_CONTEXT, productInput(id));
    await expect(productCategories.remove(SYSTEM_CONTEXT, id)).rejects.toThrow("使用停止");
    await productLifecycle.remove(SYSTEM_CONTEXT, product.id);
    await productCategories.remove(SYSTEM_CONTEXT, id);
    expect(await db.auditLog.count({ where: { entityId: id, entityType: "productCategory" } })).toBe(3);
  });

  it("使用停止の区分は新しく選べないが、付けてある製品は編集できる", async () => {
    const { id } = await newCategory("TEST-3", "停止する区分");
    const product = await createProduct(SYSTEM_CONTEXT, productInput(id));
    await productCategories.setActive(SYSTEM_CONTEXT, id, false);
    await expect(createProduct(SYSTEM_CONTEXT, productInput(id))).rejects.toThrow("使用中の区分");
    await updateProduct(SYSTEM_CONTEXT, product.id, 1, { ...productInput(id), name: "改名した製品" });
    await expect(createProduct(SYSTEM_CONTEXT, productInput(steel.id)), "材料の区分").rejects.toThrow("使用中の区分");
  });
});

describe("社員と利用者", () => {
  it("退職処理でログインも停止し、取り消しても自動では再開しない", async () => {
    const employee = await newEmployee();
    const account = await newAccount(employee.id);
    await db.session.create({
      data: { userId: account.id, token: `t-${account.id}`, expiresAt: new Date(Date.now() + 3_600_000) },
    });

    await retireEmployee(SYSTEM_CONTEXT, employee.id, "2026-03-31");
    const isActive = async () => (await db.user.findUniqueOrThrow({ where: { id: account.id } })).isActive;
    expect(await isActive()).toBe(false);
    expect(await db.session.count({ where: { userId: account.id } })).toBe(0);
    await expect(setUserActive(SYSTEM_CONTEXT, account.id, true)).rejects.toThrow("退職済みの社員");

    await reinstateEmployee(SYSTEM_CONTEXT, employee.id);
    expect(await isActive()).toBe(false);
    await setUserActive(SYSTEM_CONTEXT, account.id, true);
    expect(await isActive()).toBe(true);
  });

  it("人事の権限だけでは、システム管理者を退職処理できない", async () => {
    const employee = await newEmployee();
    const account = await newAccount(employee.id, "ADMIN");
    await expect(retireEmployee(contextOf(false), employee.id, "2026-03-31")).rejects.toThrow(
      "この社員はシステム管理者です",
    );
    const unchanged = await db.employee.findUniqueOrThrow({ where: { id: employee.id } });
    expect(unchanged.retirementDate).toBeNull();

    await retireEmployee(contextOf(true), employee.id, "2026-03-31");
    expect((await db.user.findUniqueOrThrow({ where: { id: account.id } })).isActive).toBe(false);
  });

  it("入社日より前の退職日は受け付けない", async () => {
    const { id } = await newEmployee("2026-04-01");
    await expect(retireEmployee(SYSTEM_CONTEXT, id, "2026-03-31")).rejects.toThrow("入社日以降");
  });

  it("1 人の社員に 2 つのアカウントを付けられず、退職者にも付けられない", async () => {
    const employee = await newEmployee();
    await newAccount(employee.id);
    await expect(newAccount(employee.id)).rejects.toThrow("既に利用者");
    const other = await newAccount(null);
    await expect(
      updateUser(SYSTEM_CONTEXT, other.id, { ...other.values, employeeId: employee.id }),
    ).rejects.toThrow("既に利用者");

    const retired = await newEmployee();
    await retireEmployee(SYSTEM_CONTEXT, retired.id, "2026-03-31");
    await expect(newAccount(retired.id)).rejects.toThrow("在籍中の社員を選択してください");
  });

  it("アカウントのある社員は削除できない", async () => {
    const employee = await newEmployee();
    await newAccount(employee.id);
    await expect(removeEmployee(SYSTEM_CONTEXT, employee.id)).rejects.toThrow("削除できません");
    const unused = await newEmployee();
    await removeEmployee(SYSTEM_CONTEXT, unused.id);
    expect(await db.employee.findUnique({ where: { id: unused.id } })).toBeNull();
  });
});

describe("部署", () => {
  const current = async () =>
    (await listDepartments()).map(({ id, name }) => ({ departmentId: id, name }));

  it("名前の入れ替え、追加、並べ替え、削除を一度に保存できる", async () => {
    const before = await current();
    const [first, second, ...rest] = before;
    await saveDepartments(SYSTEM_CONTEXT, {
      departments: [
        { departmentId: "", name: "試作部" },
        { ...first!, name: second!.name },
        { ...second!, name: first!.name },
        ...rest,
      ],
    });
    const after = await current();
    expect(after.map((row) => row.name)).toEqual([
      "試作部",
      second!.name,
      first!.name,
      ...rest.map((row) => row.name),
    ]);
    await saveDepartments(SYSTEM_CONTEXT, { departments: before });
    expect(await current()).toEqual(before);
  });

  it("社員がいる部署は削除できない", async () => {
    const rows = await current();
    await expect(saveDepartments(SYSTEM_CONTEXT, { departments: rows.slice(1) })).rejects.toThrow(
      "削除できません",
    );
    expect(await current()).toEqual(rows);
  });
});
