import { afterAll, describe, expect, it } from "vitest";
import { getClockState, getMonthlyAttendance, listMonthlyAttendance } from "@/features/attendance/queries";
import { attendanceListSchema, attendanceSchema } from "@/features/attendance/schema";
import * as attendance from "@/features/attendance/service";
import { timeOn } from "@/features/attendance/calc";
import { loadCalendar } from "@/features/calendar/service";
import { addCalendarDays, addMonths, datesBetween, monthRange } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor } from "../support/actors";
import { management, planner, today, warehouse } from "../support/flows";

afterAll(() => db.$disconnect());

const worker = await contextFor("worker");
const hr = await contextFor("hr");
const calendar = await loadCalendar(db);
/** 先月。すべての日が過ぎている */
const month = addMonths(today.slice(0, 7), -1);
const { from, to } = monthRange(month);
const workingDays = datesBetween(from, to).filter((date) => calendar.isWorking(date));
const holiday = datesBetween(from, to).find((date) => !calendar.isWorking(date))!;

const employeeOf = async (userId: string) =>
  (await db.user.findUniqueOrThrow({ where: { id: userId } })).employeeId!;
const workerId = await employeeOf(worker.actor.id);
const load = async (employeeId: string, target = month) => (await getMonthlyAttendance(employeeId, target))!;
const sheetOf = async (employeeId: string) => {
  const { id, version } = (await load(employeeId)).sheet!;
  return { id, version };
};

const day = (employeeId: string, workDate: string, values: Partial<Record<string, string>> = {}) =>
  attendanceSchema.parse({
    employeeId,
    workDate,
    type: "WORK",
    startTime: "08:30",
    endTime: "17:30",
    breakMinutes: "60",
    notes: "",
    ...values,
  });
const punch = (context: typeof worker, date: string, time: string, nextDay = false) => ({
  ...context,
  now: timeOn(date, time, nextDay),
});

describe("打刻", () => {
  it("出勤と退勤を記録し、長い勤務では所定の休憩を差し引く", async () => {
    const date = workingDays[0]!;
    await expect(attendance.clockOut(punch(worker, date, "08:00"))).rejects.toThrow("出勤の記録が見つかりません");
    await attendance.clockIn(punch(worker, date, "08:25"));
    await expect(attendance.clockIn(punch(worker, date, "08:26"))).rejects.toThrow("退勤を記録していません");
    expect((await getClockState(workerId, timeOn(date, "12:00"))).open).not.toBeNull();
    await attendance.clockOut(punch(worker, date, "18:25"));
    await expect(attendance.clockIn(punch(worker, date, "18:30"))).rejects.toThrow("既に記録しています");

    const record = (await load(workerId)).days.find((row) => row.date === date)!;
    expect(record.record).toMatchObject({ breakMinutes: 60, isManual: false });
    expect(record.totals).toMatchObject({ workedMinutes: 540, overtimeMinutes: 60, lateCount: 0 });
  });

  it("日をまたぐ退勤は、出勤した日の記録にする。押し忘れた記録は、翌日の出勤を妨げない", async () => {
    const [, night, forgotten, next] = workingDays as [string, string, string, string];
    await attendance.clockIn(punch(worker, night, "15:00"));
    await attendance.clockOut(punch(worker, night, "01:00", true));
    const overnight = (await load(workerId)).days.find((row) => row.date === night)!;
    expect(overnight.totals).toMatchObject({ workedMinutes: 540, lateNightMinutes: 180, lateCount: 1 });

    await attendance.clockIn(punch(worker, forgotten, "08:30"));
    await expect(attendance.clockOut(punch(worker, addCalendarDays(forgotten, 1), "08:30"))).rejects.toThrow(
      "出勤の記録が見つかりません",
    );
    await attendance.clockIn(punch(worker, next, "08:30"));
    await attendance.clockOut(punch(worker, next, "17:30"));
    expect((await load(workerId)).missingDates).toContain(forgotten);
  });

  it("2 つの画面から同時に出勤しても、記録は 1 件になる", async () => {
    const date = workingDays[0]!;
    const context = punch(warehouse, date, "08:20");
    const results = await Promise.allSettled([attendance.clockIn(context), attendance.clockIn(context)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const employeeId = await employeeOf(warehouse.actor.id);
    expect(await db.attendanceRecord.count({ where: { employeeId } })).toBe(1);
  });
});

describe("入力と修正", () => {
  it("本人と勤怠を管理する人だけが直せ、変更の内容を監査ログに残す", async () => {
    const date = workingDays[2]!;
    await expect(attendance.saveAttendance(planner, day(workerId, date))).rejects.toThrow("ほかの社員の勤怠");
    await expect(attendance.removeAttendance(planner, { employeeId: workerId, workDate: date })).rejects.toThrow(
      "ほかの社員の勤怠",
    );
    await attendance.saveAttendance(worker, day(workerId, date, { endTime: "17:45", notes: "退勤の押し忘れ" }));
    await attendance.saveAttendance(hr, day(workerId, date, { endTime: "18:00", notes: "退勤の押し忘れ" }));
    const audit = await db.auditLog.findFirstOrThrow({
      where: { entityType: "attendance", entityId: workerId },
      orderBy: { id: "desc" },
    });
    expect(audit).toMatchObject({ actorId: hr.actor.id, changes: { 退勤: { before: "17:45", after: "18:00" } } });
    const record = (await load(workerId)).days.find((row) => row.date === date)!.record;
    expect(record).toMatchObject({ isManual: true, notes: "退勤の押し忘れ" });
  });

  it("あり得ない内容は受け付けない", async () => {
    const date = workingDays[4]!;
    const save = (workDate: string, values: Partial<Record<string, string>>) =>
      attendance.saveAttendance(worker, day(workerId, workDate, values));
    await expect(save(date, { endTime: "" })).rejects.toThrow("退勤の時刻");
    await expect(save(date, { startTime: "" })).rejects.toThrow("出勤の時刻");
    await expect(save(date, { startTime: "09:00", endTime: "09:30" })).rejects.toThrow("勤務した時間より短く");
    await expect(save(holiday, { type: "PAID_LEAVE" })).rejects.toThrow("休業日には");
    await expect(save("1990-01-08", {})).rejects.toThrow("在籍していない日");

    const future = calendar.shift(today, 5);
    await expect(save(future, {})).rejects.toThrow("休暇だけ");
    await expect(save(future, { type: "HALF_LEAVE" })).rejects.toThrow("時刻は入力できません");
    // 休暇は前もって登録できる。半日の休暇は、当日に打刻する
    await save(future, { type: "HALF_LEAVE", startTime: "", endTime: "" });
    await attendance.clockIn(punch(worker, future, "13:00"));
    expect((await getClockState(workerId, timeOn(future, "14:00"))).open?.type).toBe("HALF_LEAVE");
    await attendance.removeAttendance(worker, { employeeId: workerId, workDate: future });

    await save(future, { type: "PAID_LEAVE" });
    await expect(attendance.clockIn(punch(worker, future, "08:30"))).rejects.toThrow("休みとして登録");
    await attendance.removeAttendance(worker, { employeeId: workerId, workDate: future });
  });
});

describe("月ごとの申請と承認", () => {
  it("すべての稼働日を入力して申請し、承認すると集計を残して変更できなくなる", async () => {
    await expect(attendance.requestAttendanceApproval(worker, await sheetOf(workerId))).rejects.toThrow(
      "入力が終わっていない日",
    );
    const missing = (await load(workerId)).missingDates;
    for (const [index, date] of missing.entries()) {
      await attendance.saveAttendance(
        worker,
        day(workerId, date, index === 0 ? { type: "PAID_LEAVE" } : index === 1 ? { type: "ABSENCE" } : {}),
      );
    }
    await attendance.saveAttendance(worker, day(workerId, holiday, { endTime: "12:30", breakMinutes: "0" }));
    await attendance.requestAttendanceApproval(worker, await sheetOf(workerId));
    const date = workingDays[5]!;
    await expect(attendance.saveAttendance(hr, day(workerId, date))).rejects.toThrow("承認待ちのため");

    await attendance.returnAttendance(hr, await sheetOf(workerId), "残業の理由を書いてください");
    expect((await load(workerId)).sheet).toMatchObject({ status: "OPEN", rejectionReason: "残業の理由を書いてください" });
    await attendance.requestAttendanceApproval(worker, await sheetOf(workerId));
    const before = await load(workerId);
    expect(before.totals).toMatchObject({
      workDays: workingDays.length - 1,
      leaveDays: 1,
      absenceDays: 1,
      holidayMinutes: 240,
    });
    await attendance.approveAttendance(hr, await sheetOf(workerId));

    // 承認したあとで始業時刻を変えても、集計は変わらない
    await db.companySetting.update({ where: { id: 1 }, data: { workStartTime: "08:00" } });
    const approved = await load(workerId);
    await db.companySetting.update({ where: { id: 1 }, data: { workStartTime: "08:30" } });
    expect(approved.status).toBe("APPROVED");
    expect(approved.totals).toMatchObject(before.totals);
    await expect(attendance.saveAttendance(worker, day(workerId, date))).rejects.toThrow("承認済のため");

    await attendance.returnAttendance(hr, await sheetOf(workerId), "出張の記録もれ");
    expect((await load(workerId)).status).toBe("OPEN");
    const notices = await db.notification.findMany({ where: { userId: worker.actor.id }, orderBy: { createdAt: "asc" } });
    expect(notices.map((row) => row.title).filter((title) => title.startsWith("勤怠"))).toEqual([
      "勤怠が差し戻されました",
      "勤怠が承認されました",
      "勤怠の承認が取り消されました",
    ]);
  });

  it("自分の勤怠は承認できず、アカウントのない社員の分は代わりに申請できる", async () => {
    const hrId = await employeeOf(hr.actor.id);
    for (const date of workingDays) await attendance.saveAttendance(hr, day(hrId, date));
    await attendance.requestAttendanceApproval(hr, await sheetOf(hrId));
    await expect(attendance.approveAttendance(hr, await sheetOf(hrId))).rejects.toThrow("自分が申請したもの");
    await attendance.approveAttendance(management, await sheetOf(hrId));

    const other = await db.employee.findFirstOrThrow({
      where: { user: null, retirementDate: null, employmentType: "PART_TIME" },
    });
    // パートは、出勤した日だけを入力すればよい
    await attendance.saveAttendance(hr, day(other.id, workingDays[0]!, { startTime: "09:30", endTime: "14:30", breakMinutes: "0" }));
    await attendance.requestAttendanceApproval(hr, await sheetOf(other.id));
    await attendance.approveAttendance(management, await sheetOf(other.id));
    expect((await load(other.id)).totals).toMatchObject({ workDays: 1, workedMinutes: 300, lateCount: 0 });

    const approved = await listMonthlyAttendance(attendanceListSchema.parse({ month, status: "APPROVED" }));
    expect(approved.map((row) => row.employee.id).sort()).toEqual([hrId, other.id].sort());
  });
});
