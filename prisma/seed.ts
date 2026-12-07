/**
 * 初期データの登録。何度実行しても既存データは上書きしない。
 *
 *   npm run db:seed
 */
import "dotenv/config";
import { createUser, updateUser } from "@/features/users/service";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { newPasswordSchema } from "@/lib/password-policy";
import { ROLE_CODES, ROLE_DEFAULTS, withRequiredViews } from "@/lib/permissions";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import { seedMasters } from "./seed/masters";
import { seedProduction } from "./seed/production";

async function seedRoles() {
  for (const [index, code] of ROLE_CODES.entries()) {
    const { name, description, permissions } = ROLE_DEFAULTS[code];
    const existing = await db.role.findUnique({ where: { code } });
    if (existing) continue;
    await db.role.create({
      data: {
        code,
        name,
        description,
        sortOrder: (index + 1) * 10,
        permissions: {
          create: withRequiredViews(permissions).map((permission) => ({ permission })),
        },
      },
    });
  }
}

async function seedCompany() {
  await db.companySetting.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: "株式会社アークテック製作所",
      nameKana: "カブシキガイシャアークテックセイサクショ",
      representative: "代表取締役 有坂 誠一",
      postalCode: "999-0000",
      address: "長野県架空市みらい工業団地 1-2-3",
      phone: "000-000-1200",
      fax: "000-000-1201",
      email: "info@arctech.example",
      invoiceRegistrationNumber: "T0000000000000",
      bankName: "みらい架空銀行",
      bankBranch: "工業団地支店",
      bankAccountType: "普通",
      bankAccountNumber: "0012345",
      bankAccountHolder: "カ)アークテックセイサクショ",
      fiscalYearStartMonth: 4,
      workStartTime: "08:30",
      workEndTime: "17:30",
      breakMinutes: 60,
    },
  });
}

async function seedUsers() {
  const password = newPasswordSchema.safeParse(process.env.DEMO_USER_PASSWORD);
  if (!password.success) {
    throw new Error(`DEMO_USER_PASSWORD を設定してください。${password.error.issues[0]?.message}`);
  }
  for (const account of DEMO_ACCOUNTS) {
    const employee = await db.employee.findFirst({
      where: { email: account.email, retirementDate: null, user: null },
    });
    const existing = await db.user.findUnique({
      where: { email: account.email },
      include: { roles: { include: { role: true } } },
    });
    if (!existing) {
      await createUser(
        SYSTEM_CONTEXT,
        { ...account, roleCodes: [...account.roleCodes], employeeId: employee?.id ?? null },
        { password: password.data },
      );
    } else if (employee && !existing.employeeId) {
      // 社員マスタができる前に登録した利用者には、社員だけをひも付ける
      await updateUser(SYSTEM_CONTEXT, existing.id, {
        name: existing.name,
        nameKana: existing.nameKana,
        email: existing.email,
        roleCodes: existing.roles.map(({ role }) => role.code),
        employeeId: employee.id,
      });
    }
  }
}

async function main() {
  await seedRoles();
  await seedCompany();
  await seedMasters();
  await seedProduction();
  await seedUsers();
  const counts = {
    利用者: await db.user.count(),
    社員: await db.employee.count(),
    得意先: await db.customer.count(),
    仕入先: await db.supplier.count(),
    製品: await db.product.count(),
    材料: await db.material.count(),
  };
  const summary = Object.entries(counts).map(([label, count]) => `${label} ${count} 件`);
  console.log(`初期データを登録しました(${summary.join("、")})`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
