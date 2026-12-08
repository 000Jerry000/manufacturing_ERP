import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { getClockState, getMonthlyAttendance } from "@/features/attendance/queries";
import { getCostDetail, listCosts } from "@/features/costs/queries";
import { costListSchema } from "@/features/costs/schema";
import { laborByGroup, laborByMonth } from "@/features/reports/operations";
import { addCalendarDays, timeOn } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor } from "../../support/actors";
import { watchConsistency } from "../../support/consistency";
import { planner, releasedPlan } from "../../support/flows";
import { race, refused, send, submit } from "../../support/send";
import { orderOf } from "../../support/shopfloor";
import { auditOf, targetOf } from "../../support/versions";
import { type Workshop, newWorker, newWorkshop, workday } from "../../support/workshop";

/** シナリオ 7: 打刻と、作業実績による直接労務費、製造原価 */

const attendance = await import("@/features/attendance/actions");
const work = await import("@/features/work-logs/actions");

const expectConsistent = await watchConsistency();
const hr = await contextFor("hr");
const month = workday.slice(0, 7);
let shop: Workshop;
let operator: Awaited<ReturnType<typeof newWorker>>;
let planId: string;

const at = (time: string) => vi.setSystemTime(timeOn(workday, time));
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterAll(async () => {
  vi.useRealTimers();
  await db.$disconnect();
});
beforeEach(async () => {
  at("08:00");
  shop = await newWorkshop();
  operator = await newWorker("試験 三郎");
  planId = await releasedPlan(shop.shaft, "40");
});

const finishInput = async (logId: string, goodQuantity: string, complete: "YES" | "NO" = "NO") => ({
  ...(await targetOf("workLog", logId)),
  breakMinutes: "0",
  goodQuantity,
  defectQuantity: "",
  defectCategoryId: "",
  complete,
  notes: "",
});
const dayOf = async () => (await getMonthlyAttendance(operator.employeeId, month))!.days.find((row) => row.date === workday)!;
const costOf = async () => {
  const { actual } = (await getCostDetail(planId))!;
  return [actual.labor, actual.overhead].map(String);
};

it("出勤から退勤までの間に 2 つの工程で作業すると、勤務時間と直接労務費が、原価と労務の集計に反映される", async () => {
  const [before] = await laborByMonth({ from: month, to: month });
  const [lathe, finishing] = (await orderOf(planId)).operations;

  // 8:25 に出勤し、12:00〜12:45 と 15:00〜15:15 に休み、18:00 に退勤する
  at("08:25");
  await send(operator, attendance.clockInAction, {});
  at("08:30");
  const first = await send(operator, work.startWorkAction, { operationId: lathe!.id, workType: "RUN" });
  at("10:30");
  await send(operator, work.finishWorkAction, await finishInput(first.id, "40", "YES"));
  at("12:00");
  await send(operator, attendance.startBreakAction, {});
  expect((await getClockState(operator.employeeId, new Date())).open).not.toBeNull();
  await refused(operator, attendance.clockOutAction, {}, "休憩中です");
  at("12:45");
  await send(operator, attendance.endBreakAction, {});
  at("13:00");
  const second = await send(operator, work.startWorkAction, { operationId: finishing!.id, workType: "RUN" });
  at("14:30");
  await send(operator, work.finishWorkAction, await finishInput(second.id, "40", "YES"));
  at("15:00");
  await send(operator, attendance.startBreakAction, {});
  at("15:15");
  await send(operator, attendance.endBreakAction, {});
  at("18:00");
  await send(operator, attendance.clockOutAction, {});

  // 勤務は 9 時間 35 分から休憩の 60 分を引いた 515 分。所定の 480 分を 35 分超える
  const day = await dayOf();
  expect(day.record).toMatchObject({ breakMinutes: 60, isManual: false });
  expect(day.totals).toMatchObject({ workedMinutes: 515, overtimeMinutes: 35 });

  // 労務費は 120 分 × 3,000 円 + 90 分 × 2,400 円、経費は 120 分 × 1,200 円 + 90 分 × 600 円
  const logs = await db.workLog.findMany({ where: { employeeId: operator.employeeId }, orderBy: { startedAt: "asc" } });
  expect(logs.map((row) => [row.operationId, row.minutes, String(row.laborCost), String(row.overheadCost)])).toEqual([
    [lathe!.id, 120, "6000", "2400"],
    [finishing!.id, 90, "3600", "900"],
  ]);
  expect(await costOf()).toEqual(["9600", "3300"]);
  const { number } = await orderOf(planId);
  const { rows } = await listCosts(costListSchema.parse({ q: number, status: "WIP" }));
  expect(rows.map((row) => [String(row.actual.labor), String(row.actualTotal)])).toEqual([["9600", "12900"]]);

  // 労務の集計では、勤務の 515 分のうち 210 分が、製造に直接かけた時間になる
  const [after] = await laborByMonth({ from: month, to: month });
  expect([after!.minutes - before!.minutes, after!.attendedMinutes - before!.attendedMinutes]).toEqual([210, 515]);
  expect(String(after!.labor.sub(before!.labor))).toBe("9600");
  const mine = (await laborByGroup("EMPLOYEE")({ from: month, to: month })).find((row) => row.name === "試験 三郎" && row.minutes === 210);
  expect(String(mine!.labor)).toBe("9600");
  await expectConsistent();
});

it("作業の訂正と取消は、理由を残して、原価を計算し直す", async () => {
  const [lathe] = (await orderOf(planId)).operations;
  at("17:00");
  const values = {
    employeeId: operator.employeeId,
    workType: "RUN" as const,
    workDate: workday,
    startTime: "09:00",
    endTime: "12:00",
    breakMinutes: "0",
    goodQuantity: "20",
    defectQuantity: "",
    defectCategoryId: "",
    notes: "",
  };
  const input = { ...values, operationId: lathe!.id, complete: "NO" as const };
  const { id } = await send(operator, work.recordWorkAction, input);
  expect(await costOf()).toEqual(["9000", "3600"]);
  await refused(operator, work.recordWorkAction, { ...input, startTime: "11:00", endTime: "13:00" }, "時間が重なっています");

  const correct = async (changes: object) => ({
    ...(await targetOf("workLog", id)),
    values: { ...values, reason: "終了時刻の誤り", ...changes },
  });
  await refused(operator, work.updateWorkAction, await correct({ endTime: "11:00", reason: "" }), "訂正の理由", "values.reason");
  await send(operator, work.updateWorkAction, await correct({ endTime: "11:00" }));
  expect(await costOf()).toEqual(["6000", "2400"]);
  await send(operator, work.cancelWorkAction, { ...(await targetOf("workLog", id)), reason: "別の製造指示の作業" });
  expect(await db.workLog.findUniqueOrThrow({ where: { id } })).toMatchObject({ cancelReason: "別の製造指示の作業", minutes: 120 });
  const audit = await auditOf(id);
  expect(audit.some((row) => row.includes("訂正") || row.includes("変更"))).toBe(true);
  expect(audit.at(-1)).toContain("取り消");
  await expectConsistent();
});

it("二重の打刻、順番の誤った打刻、ほかの人の作業、先の時刻の作業を断る", async () => {
  const [lathe] = (await orderOf(planId)).operations;
  await refused(operator, attendance.clockOutAction, {}, "出勤の記録が見つかりません");
  await refused(operator, attendance.startBreakAction, {}, "出勤の記録が見つかりません");
  at("08:30");
  const { done } = await race(...[1, 2, 3].map(() => submit(operator, attendance.clockInAction, {})));
  expect(done).toHaveLength(1);
  expect(await db.attendanceRecord.count({ where: { employeeId: operator.employeeId } })).toBe(1);
  await refused(operator, attendance.endBreakAction, {}, "休憩の開始を記録していません");
  at("12:00");
  expect((await race(...[1, 2].map(() => submit(operator, attendance.startBreakAction, {})))).done).toHaveLength(1);
  at("13:00");
  expect((await race(...[1, 2].map(() => submit(operator, attendance.endBreakAction, {})))).done).toHaveLength(1);

  const record = (values: object) => ({
    operationId: lathe!.id,
    employeeId: "",
    workType: "RUN" as const,
    workDate: workday,
    startTime: "09:00",
    endTime: "10:00",
    breakMinutes: "0",
    goodQuantity: "1",
    defectQuantity: "",
    defectCategoryId: "",
    complete: "NO" as const,
    notes: "",
    ...values,
  });
  const other = await newWorker("試験 四郎");
  await refused(operator, work.recordWorkAction, record({ employeeId: other.employeeId }), "ほかの社員の作業は登録できません");
  await refused(operator, work.recordWorkAction, record({ startTime: "12:30", endTime: "14:00" }), "まだ終わっていない時刻");
  await refused(operator, work.recordWorkAction, record({ workDate: addCalendarDays(workday, 1) }), "今日までの日付");
  await refused(operator, work.recordWorkAction, record({ breakMinutes: "60" }), "短くしてください", "breakMinutes");
  await refused(operator, work.recordWorkAction, record({ defectQuantity: "1" }), "不良の分類", "defectCategoryId");
  await refused(hr, work.recordWorkAction, record({}), "権限がありません");
  expect(await db.workLog.count({ where: { employeeId: operator.employeeId } })).toBe(0);
  at("17:30");
  await send(operator, attendance.clockOutAction, {});
  await refused(operator, attendance.clockInAction, {}, "既に記録しています");
  expect((await dayOf()).totals).toMatchObject({ workedMinutes: 480, overtimeMinutes: 0 });
  // 生産管理は、作業者の代わりに登録できる
  const { id } = await send(planner, work.recordWorkAction, record({ employeeId: other.employeeId }));
  expect((await db.workLog.findUniqueOrThrow({ where: { id } })).employeeId).toBe(other.employeeId);
  await expectConsistent();
});
