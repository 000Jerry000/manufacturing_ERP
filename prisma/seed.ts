/**
 * デモデータの登録。架空の会社のマスタ、デモアカウント、取引の履歴を登録する。何度実行しても既存データは上書きしない。
 *
 *   npm run db:seed:demo          マスタと、運用開始から昨日までの取引
 *   npm run db:seed:demo:masters  マスタだけ
 *
 * パスワードは DEMO_USER_PASSWORD にする。--demo を付けると、発表用のデモ環境の原本を作る(scripts/demo.ts を参照)。
 *
 * 本番のデータベースには登録しない。手元の PC のデータベースだけで実行でき、ほかへは npm run db:copy で送る。
 * 本番の初期設定は npm run db:init で行う(scripts/init-production.ts)。
 */
import "dotenv/config";
import { describeDatabase, isLocalDatabase } from "../scripts/database-url";
import { createUser, updateUser } from "@/features/users/service";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { businessToday } from "@/lib/format";
import { newPasswordSchema } from "@/lib/password-policy";
import { db } from "@/server/db";
import { clockInToday, seedDemoHistory } from "./seed/demo";
import { DEMO_PASSWORDS } from "./seed/demo-credentials";
import { SEED_CONTEXT, openingDate } from "./seed/helpers";
import { seedMasters } from "./seed/masters";
import { seedProduction } from "./seed/production";
import { seedRoles } from "./seed/roles";

/** 発表用のデモ環境の原本。README に載せたパスワードを使い、今日の出勤は、写すときに記録する */
const isDemo = process.argv.includes("--demo");
const isMastersOnly = process.argv.includes("--masters-only");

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

function passwordFor(email: keyof typeof DEMO_PASSWORDS) {
  if (isDemo) return DEMO_PASSWORDS[email];
  const password = newPasswordSchema.safeParse(process.env.DEMO_USER_PASSWORD);
  if (password.success) return password.data;
  throw new Error(`DEMO_USER_PASSWORD を設定してください。${password.error.issues[0]?.message}`);
}

async function seedUsers() {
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
        SEED_CONTEXT,
        { ...account, roleCodes: [...account.roleCodes], employeeId: employee?.id ?? null },
        { password: passwordFor(account.email) },
      );
    } else if (employee && !existing.employeeId) {
      // 社員マスタができる前に登録した利用者には、社員だけをひも付ける
      await updateUser(SEED_CONTEXT, existing.id, {
        name: existing.name,
        nameKana: existing.nameKana,
        email: existing.email,
        roleCodes: existing.roles.map(({ role }) => role.code),
        employeeId: employee.id,
      });
    }
  }
}

async function report(title: string, counts: Record<string, Promise<number>>) {
  const parts = await Promise.all(Object.entries(counts).map(async ([label, count]) => `${label} ${await count} 件`));
  console.log(`${title}(${parts.join("、")})`);
}

/** 本番のデータベースに、架空の会社と、パスワードを共有するデモアカウントを登録しないようにする */
function assertLocalDatabase() {
  if (process.env.VERCEL) throw new Error("Vercel のビルドでは、デモデータを登録しません。");
  if (isLocalDatabase(process.env.DATABASE_URL ?? "")) return;
  throw new Error(
    [
      `デモデータは、手元の PC のデータベースにだけ登録します(接続先: ${describeDatabase(process.env.DATABASE_URL ?? "")})。`,
      "デモ用に用意したデータベースへは、手元で登録してから npm run db:copy で送ってください(docs/deployment.md を参照)。",
      "本番の初期設定には npm run db:init を使います。",
    ].join("\n"),
  );
}

async function main() {
  assertLocalDatabase();
  await seedRoles();
  await seedCompany();
  await seedMasters({ withHistory: !isMastersOnly });
  await seedProduction();
  await seedUsers();
  await report("マスタを登録しました", {
    利用者: db.user.count(),
    社員: db.employee.count(),
    得意先: db.customer.count(),
    仕入先: db.supplier.count(),
    製品: db.product.count(),
    材料: db.material.count(),
  });
  if (isMastersOnly) return;

  console.log("取引の履歴を登録しています。数分かかります。");
  const now = new Date();
  const period = { opening: openingDate(), today: businessToday(now) };
  if (!(await seedDemoHistory(period))) {
    console.log(
      "取引か勤怠の記録が既にあるため、取引の履歴は登録しませんでした。すべて消して作り直すには npm run db:reset を実行してください。",
    );
    return;
  }
  if (!isDemo) await clockInToday({ ...period, now });
  await report("取引の履歴を登録しました", {
    見積: db.quotation.count(),
    受注: db.salesOrder.count(),
    製造指示: db.productionOrder.count(),
    購買依頼: db.purchaseRequest.count(),
    発注: db.purchaseOrder.count(),
    入出庫: db.stockMovement.count(),
    請求: db.invoice.count(),
    入金: db.payment.count(),
  });
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
