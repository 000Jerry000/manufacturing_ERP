import { costPolicySchema, employeeRateSchema, processRateSchema } from "@/features/cost-rates/schema";
import { addCostPolicy, addEmployeeRate, addProcessRate } from "@/features/cost-rates/service";
import { addMonths } from "@/lib/work-calendar";
import { db } from "@/server/db";
import type { Day } from "./world";

/** 社員ごとの時間単価(給与と社会保険料などの会社の負担を、年間の勤務時間で割ったもの) */
const EMPLOYEE_RATES: Record<string, string> = {
  E0005: "3250",
  E0013: "4300",
  E0014: "3550",
  E0015: "2950",
  E0016: "3300",
  E0017: "1850",
  E0019: "2900",
  E0020: "2500",
};

type Revision = { process: string; laborRate: string; overheadRate: string };

/** 電気料金の値上げに合わせた、機械の経費の見直し。3 か月前の月初から適用する */
const ENERGY: Revision[] = [
  { process: "OP020", laborRate: "3400", overheadRate: "3350" },
  { process: "OP030", laborRate: "3600", overheadRate: "5050" },
  { process: "OP040", laborRate: "3600", overheadRate: "3750" },
];

/** 来月から適用する予定の、賃金の改定 */
const WAGES: Revision[] = [
  { process: "OP020", laborRate: "3500", overheadRate: "3350" },
  { process: "OP030", laborRate: "3700", overheadRate: "5050" },
];

async function revise(day: Day, rows: Revision[], effectiveFrom: string, notes: string) {
  for (const { process, ...rates } of rows) {
    const { id: processId } = await db.process.findUniqueOrThrow({ where: { code: process } });
    await addProcessRate(day.as("accounting"), processRateSchema.parse({ processId, effectiveFrom, notes, ...rates }));
  }
}

/** 原価計算の基準と、時間単価の見直し */
export async function maintainRates(day: Day) {
  const { dates, today, employees } = day.world;
  if (day.date === dates[0]) {
    await addCostPolicy(
      day.as("accounting"),
      costPolicySchema.parse({
        effectiveFrom: day.date,
        laborMethod: "PROCESS",
        overtimePremium: "25",
        overheadMethod: "PROCESS_HOUR",
        overheadRate: "0",
        notes: "時間外の割増賃金を、労務費に含める",
      }),
    );
    for (const [code, hourlyRate] of Object.entries(EMPLOYEE_RATES)) {
      const values = { employeeId: employees.get(code)!.id, effectiveFrom: day.date, hourlyRate, notes: "" };
      await addEmployeeRate(day.as("accounting"), employeeRateSchema.parse(values));
    }
  }
  const energyFrom = `${addMonths(today.slice(0, 7), -3)}-01`;
  if (day.date === dates.filter((date) => date < energyFrom).at(-3)) {
    await revise(day, ENERGY, energyFrom, "電気料金の値上げ");
  }
  if (day.daysAgo === 3) await revise(day, WAGES, `${addMonths(today.slice(0, 7), 1)}-01`, "賃金の改定");
}
