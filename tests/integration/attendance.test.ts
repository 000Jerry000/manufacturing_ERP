import { afterAll, describe, expect, it } from "vitest";
import * as corrections from "@/features/attendance/correction-service";
import * as grants from "@/features/attendance/leave-grant-service";
import { findLeaveAccount, listLeaveRequestsIn } from "@/features/attendance/leave-queries";
import * as leave from "@/features/attendance/leave-service";
import { getClockState, getMonthlyAttendance, listCorrections, listMonthlyAttendance } from "@/features/attendance/queries";
import {
  attendanceListSchema,
  correctionListSchema,
  correctionSchema,
  leaveGrantSchema,
  leaveRequestSchema,
} from "@/features/attendance/schema";
import * as attendance from "@/features/attendance/service";
import { loadCalendar } from "@/features/calendar/service";
import { setShiftsSchema } from "@/features/schedules/schema";
import { setShifts } from "@/features/schedules/service";
import { fromIsoDate, toIsoDate } from "@/lib/format";
import { addCalendarDays, addMonths, datesBetween, monthRange, timeOn } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor } from "../support/actors";
import { management, planner, today, warehouse } from "../support/flows";
import { newWorker } from "../support/workshop";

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
/**
 * 打刻・修正・月ごとの承認は、製造の結合テストで作業を登録する社員とは別の社員で試す。
 * 作業の実績は勤怠の時間の中に限るため、同じ社員だと、テストの順番によって互いの記録と食い違う。
 */
const clerk = await newWorker("勤怠 試験");
const clerkId = clerk.employeeId;
const load = async (employeeId: string, target = month) => (await getMonthlyAttendance(employeeId, target))!;
const sheetOf = async (employeeId: string) => {
  const { id, version } = (await load(employeeId)).sheet!;
  return { id, version };
};

const day = (employeeId: string, workDate: string, values: Partial<Record<string, string>> = {}) =>
  correctionSchema.parse({
    employeeId,
    workDate,
    type: "WORK",
    startTime: "08:30",
    endTime: "17:30",
    breakMinutes: "60",
    notes: "",
    reason: "打刻の記録もれ",
    ...values,
  });
const punch = (context: typeof worker, date: string, time: string, nextDay = false) => ({
  ...context,
  now: timeOn(date, time, nextDay),
});

describe("打刻", () => {
  it("出勤と退勤を記録し、長い勤務では所定の休憩を差し引く", async () => {
    const date = workingDays[0]!;
    await expect(attendance.clockOut(punch(clerk, date, "08:00"))).rejects.toThrow("出勤の記録が見つかりません");
    await attendance.clockIn(punch(clerk, date, "08:25"));
    await expect(attendance.clockIn(punch(clerk, date, "08:26"))).rejects.toThrow("退勤を記録していません");
    expect((await getClockState(clerkId, timeOn(date, "12:00"))).open).not.toBeNull();
    await attendance.clockOut(punch(clerk, date, "18:25"));
    await expect(attendance.clockIn(punch(clerk, date, "18:30"))).rejects.toThrow("既に記録しています");

    const record = (await load(clerkId)).days.find((row) => row.date === date)!;
    expect(record.record).toMatchObject({ breakMinutes: 60, isManual: false });
    expect(record.totals).toMatchObject({ workedMinutes: 540, overtimeMinutes: 60, lateCount: 0 });
  });

  it("日をまたぐ退勤は、出勤した日の記録にする。押し忘れた記録は、翌日の出勤を妨げない", async () => {
    const [, night, forgotten, next] = workingDays as [string, string, string, string];
    await attendance.clockIn(punch(clerk, night, "15:00"));
    await attendance.clockOut(punch(clerk, night, "01:00", true));
    const overnight = (await load(clerkId)).days.find((row) => row.date === night)!;
    expect(overnight.totals).toMatchObject({ workedMinutes: 540, lateNightMinutes: 180, lateCount: 1 });

    await attendance.clockIn(punch(clerk, forgotten, "08:30"));
    await expect(attendance.clockOut(punch(clerk, addCalendarDays(forgotten, 1), "08:30"))).rejects.toThrow(
      "出勤の記録が見つかりません",
    );
    await attendance.clockIn(punch(clerk, next, "08:30"));
    await attendance.clockOut(punch(clerk, next, "17:30"));
    expect((await load(clerkId)).missingDates).toContain(forgotten);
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

describe("休憩の打刻", () => {
  it("打刻した休憩を合計して差し引き、休憩中は退勤できない", async () => {
    const date = workingDays[1]!;
    const at = (time: string) => punch(warehouse, date, time);
    await expect(attendance.startBreak(at("08:00"))).rejects.toThrow("出勤の記録が見つかりません");
    await attendance.clockIn(at("08:30"));
    await expect(attendance.endBreak(at("12:00"))).rejects.toThrow("休憩の開始を記録していません");
    await attendance.startBreak(at("12:00"));
    await expect(attendance.startBreak(at("12:10"))).rejects.toThrow("既に休憩中");
    await expect(attendance.clockOut(at("12:30"))).rejects.toThrow("先に休憩の終了");
    await attendance.endBreak(at("12:45"));
    await attendance.startBreak(at("15:00"));
    await attendance.endBreak(at("15:10"));
    await attendance.clockOut(at("17:30"));
    const row = (await load(await employeeOf(warehouse.actor.id))).days.find((item) => item.date === date)!;
    expect(row.record).toMatchObject({ breakMinutes: 55 });
    expect(row.record!.breaks).toHaveLength(2);
    expect(row.totals).toMatchObject({ workedMinutes: 485, overtimeMinutes: 5 });
  });
});

describe("勤怠の修正", () => {
  const missed = workingDays[2]!;
  const recordOn = async (employeeId: string, date: string) =>
    (await load(employeeId)).days.find((row) => row.date === date)!.record;
  const target = async (id: string) => {
    const { version } = await db.attendanceCorrection.findUniqueOrThrow({ where: { id } });
    return { id, version };
  };

  it("本人の申請は、承認されるまで反映しない。前後の内容と理由を残す", async () => {
    await expect(corrections.requestCorrection(planner, day(clerkId, missed))).rejects.toThrow("ほかの社員の勤怠");
    const input = day(clerkId, missed, { endTime: "17:45", reason: "退勤の押し忘れ" });
    const { id } = await corrections.requestCorrection(clerk, input);
    expect((await recordOn(clerkId, missed))?.clockOutAt).toBeNull();
    await expect(corrections.requestCorrection(clerk, input)).rejects.toThrow("承認を待っている修正");
    await expect(corrections.correctAttendance(hr, input)).rejects.toThrow("承認を待っている修正");
    const pending = await listCorrections(correctionListSchema.parse({ status: "PENDING" }));
    expect(pending.rows.map((row) => row.id)).toContain(id);

    await corrections.approveCorrection(hr, await target(id));
    expect(await recordOn(clerkId, missed)).toMatchObject({ clockOutAt: timeOn(missed, "17:45"), isManual: true });
    expect(await db.attendanceCorrection.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "APPROVED",
      beforeClockOutAt: null,
      decidedById: hr.actor.id,
    });
    const audit = await db.auditLog.findFirstOrThrow({
      where: { entityType: "attendance", entityId: clerkId },
      orderBy: { id: "desc" },
    });
    expect(audit.changes).toMatchObject({ 退勤: { before: "", after: "17:45" }, 修正の理由: { after: "退勤の押し忘れ" } });
  });

  it("却下と取り下げでは、記録を変えない", async () => {
    const before = await recordOn(clerkId, missed);
    const input = day(clerkId, missed, { endTime: "20:00", reason: "残業の記録もれ" });
    const first = await corrections.requestCorrection(clerk, input);
    await expect(corrections.approveCorrection(hr, { id: first.id, version: 99 })).rejects.toThrow("ほかの利用者");
    await corrections.rejectCorrection(hr, await target(first.id), "残業の申請がありません");
    const second = await corrections.requestCorrection(clerk, input);
    await expect(corrections.withdrawCorrection(hr, await target(second.id))).rejects.toThrow("ほかの社員の申請");
    await corrections.withdrawCorrection(clerk, await target(second.id));
    expect(await recordOn(clerkId, missed)).toEqual(before);
    await expect(corrections.approveCorrection(hr, await target(second.id))).rejects.toThrow("承認待ちの修正だけ");
  });

  it("勤怠を管理する人は直接直せるが、自分の記録は、ほかの人の承認を受ける", async () => {
    await expect(corrections.correctAttendance(clerk, day(clerkId, missed))).rejects.toThrow("ほかの社員の勤怠");
    await corrections.correctAttendance(hr, day(clerkId, missed, { endTime: "18:00", notes: "確認済み" }));
    expect(await recordOn(clerkId, missed)).toMatchObject({ clockOutAt: timeOn(missed, "18:00"), notes: "確認済み" });
    await expect(corrections.correctAttendance(hr, day(clerkId, missed, { endTime: "18:00", notes: "確認済み" }))).rejects.toThrow(
      "変更した項目がありません",
    );

    const hrId = await employeeOf(hr.actor.id);
    await expect(corrections.correctAttendance(hr, day(hrId, missed))).rejects.toThrow("自分の勤怠は直接直せません");
    const { id } = await corrections.requestCorrection(hr, day(hrId, missed));
    await expect(corrections.approveCorrection(hr, await target(id))).rejects.toThrow("自分が申請したもの");
    await corrections.approveCorrection(management, await target(id));
    expect(await recordOn(hrId, missed)).not.toBeNull();
  });

  it("申請のあとで記録が変わったら、古い内容で上書きしない", async () => {
    const date = workingDays[6]!;
    const { id } = await corrections.requestCorrection(clerk, day(clerkId, date));
    await attendance.clockIn(punch(clerk, date, "09:00"));
    await expect(corrections.approveCorrection(hr, await target(id))).rejects.toThrow("この日の記録が変わっています");
    await corrections.rejectCorrection(hr, await target(id), "打刻があるため");
    await corrections.correctAttendance(hr, day(clerkId, date, { type: "DELETE", reason: "試験の終了" }));
    expect(await recordOn(clerkId, date)).toBeNull();
    await expect(corrections.correctAttendance(hr, day(clerkId, date, { type: "DELETE" }))).rejects.toThrow("この日の記録はありません");
  });

  it("合計が変わらなければ、打刻した休憩を残す", async () => {
    const id = await employeeOf(warehouse.actor.id);
    const date = workingDays[1]!;
    await corrections.correctAttendance(hr, day(id, date, { endTime: "18:00", breakMinutes: "55" }));
    expect((await recordOn(id, date))!.breaks).toHaveLength(2);
    await corrections.correctAttendance(hr, day(id, date, { endTime: "18:00", breakMinutes: "60" }));
    expect((await recordOn(id, date))!.breaks).toEqual([]);
  });

  it("あり得ない内容は受け付けない", async () => {
    const date = workingDays[4]!;
    const save = (workDate: string, values: Partial<Record<string, string>>) =>
      corrections.correctAttendance(hr, day(clerkId, workDate, values));
    await expect(save(date, { endTime: "" })).rejects.toThrow("退勤の時刻");
    await expect(save(date, { startTime: "" })).rejects.toThrow("出勤の時刻");
    await expect(save(date, { startTime: "09:00", endTime: "09:30" })).rejects.toThrow("勤務した時間より短く");
    await expect(save(date, { type: "HALF_LEAVE" })).rejects.toThrow("休暇の申請で登録");
    await expect(save(holiday, { type: "ABSENCE" })).rejects.toThrow("休みの日には");
    await expect(save("1990-01-08", {})).rejects.toThrow("在籍していない日");
    await expect(save(calendar.shift(today, 5), {})).rejects.toThrow("今日までの日付");
  });
});

describe("月ごとの申請と承認", () => {
  it("すべての勤務する日を入力して申請し、承認すると集計を残して変更できなくなる", async () => {
    await expect(attendance.requestAttendanceApproval(clerk, await sheetOf(clerkId))).rejects.toThrow(
      "入力が終わっていない日",
    );
    const missing = (await load(clerkId)).missingDates;
    for (const [index, date] of missing.entries()) {
      await corrections.correctAttendance(hr, day(clerkId, date, index === 0 ? { type: "ABSENCE" } : {}));
    }
    await corrections.correctAttendance(hr, day(clerkId, holiday, { endTime: "12:30", breakMinutes: "0" }));
    const date = workingDays[5]!;
    const waiting = await corrections.requestCorrection(clerk, day(clerkId, date, { endTime: "18:10" }));
    await expect(attendance.requestAttendanceApproval(clerk, await sheetOf(clerkId))).rejects.toThrow("承認を待っている修正");
    await corrections.withdrawCorrection(clerk, { id: waiting.id, version: 1 });

    await attendance.requestAttendanceApproval(clerk, await sheetOf(clerkId));
    await expect(corrections.correctAttendance(hr, day(clerkId, date, { endTime: "18:10" }))).rejects.toThrow("承認待ちのため");
    await attendance.returnAttendance(hr, await sheetOf(clerkId), "残業の理由を書いてください");
    expect((await load(clerkId)).sheet).toMatchObject({ status: "OPEN", rejectionReason: "残業の理由を書いてください" });
    await attendance.requestAttendanceApproval(clerk, await sheetOf(clerkId));
    const before = await load(clerkId);
    expect(before.totals).toMatchObject({ workDays: workingDays.length, absenceDays: 1, holidayMinutes: 240 });
    await attendance.approveAttendance(hr, await sheetOf(clerkId));

    // 承認したあとで始業時刻を変えても、集計は変わらない
    await db.companySetting.update({ where: { id: 1 }, data: { workStartTime: "08:00" } });
    const approved = await load(clerkId);
    await db.companySetting.update({ where: { id: 1 }, data: { workStartTime: "08:30" } });
    expect(approved.status).toBe("APPROVED");
    expect(approved.totals).toMatchObject(before.totals);
    await expect(corrections.requestCorrection(clerk, day(clerkId, date, { endTime: "18:10" }))).rejects.toThrow("承認済のため");

    await attendance.returnAttendance(hr, await sheetOf(clerkId), "出張の記録もれ");
    expect((await load(clerkId)).status).toBe("OPEN");
    const notices = await db.notification.findMany({ where: { userId: clerk.actor.id }, orderBy: { createdAt: "asc" } });
    expect(notices.map((row) => row.title).filter((title) => /^勤怠[がの](承認|差し戻)/.test(title))).toEqual([
      "勤怠が差し戻されました",
      "勤怠が承認されました",
      "勤怠の承認が取り消されました",
    ]);
  });

  it("自分の勤怠は承認できず、アカウントのない社員の分は代わりに申請できる", async () => {
    const hrId = await employeeOf(hr.actor.id);
    for (const date of (await load(hrId)).missingDates) {
      const { id } = await corrections.requestCorrection(hr, day(hrId, date));
      await corrections.approveCorrection(management, { id, version: 1 });
    }
    await attendance.requestAttendanceApproval(hr, await sheetOf(hrId));
    await expect(attendance.approveAttendance(hr, await sheetOf(hrId))).rejects.toThrow("自分が申請したもの");
    await attendance.approveAttendance(management, await sheetOf(hrId));

    const other = await db.employee.findFirstOrThrow({
      where: { user: null, retirementDate: null, employmentType: "PART_TIME" },
    });
    // 勤務パターンのないパートは、出勤した日だけを入力すればよい
    const { workPatternId } = other;
    await db.employee.update({ where: { id: other.id }, data: { workPatternId: null } });
    const short = { startTime: "09:30", endTime: "14:30", breakMinutes: "0" };
    await corrections.correctAttendance(hr, day(other.id, workingDays[0]!, short));
    await attendance.requestAttendanceApproval(hr, await sheetOf(other.id));
    await attendance.approveAttendance(management, await sheetOf(other.id));
    expect((await load(other.id)).totals).toMatchObject({ workDays: 1, workedMinutes: 300, lateCount: 0 });
    await db.employee.update({ where: { id: other.id }, data: { workPatternId } });

    const approved = await listMonthlyAttendance(attendanceListSchema.parse({ month, status: "APPROVED" }));
    expect(approved.map((row) => row.employee.id).sort()).toEqual([hrId, other.id].sort());
  });
});

describe("勤務予定", () => {
  it("予定を登録した日は、その勤務で遅刻を数える。申請した月の予定は変えられない", async () => {
    const employeeId = await employeeOf(planner.actor.id);
    const date = workingDays[7]!;
    const pattern = await db.workPattern.findUniqueOrThrow({ where: { code: "LATE" } });
    const shift = (values: Partial<Record<string, string>>) =>
      setShifts(hr, setShiftsSchema.parse({ target: employeeId, from: date, to: date, pattern: pattern.id, days: "WORKING", notes: "", ...values }));
    await attendance.clockIn(punch(planner, date, "10:20"));
    await attendance.clockOut(punch(planner, date, "19:40"));
    const totalsOf = async () => (await load(employeeId)).days.find((row) => row.date === date)!.totals;
    expect(await totalsOf()).toMatchObject({ lateCount: 1, lateMinutes: 110 });
    await shift({});
    expect(await totalsOf()).toMatchObject({ lateCount: 0, earlyCount: 0, overtimeMinutes: 20 });
    await shift({ pattern: "OFF" });
    expect(await totalsOf()).toMatchObject({ overtimeMinutes: 0, holidayMinutes: 500 });
    await shift({ pattern: "USUAL" });
    expect(await db.employeeShift.count({ where: { employeeId } })).toBe(0);

    const hrId = await employeeOf(hr.actor.id);
    await expect(shift({ target: hrId })).rejects.toThrow("承認済のため、勤務予定を変更できません");
    await expect(shift({ from: holiday, to: holiday })).rejects.toThrow("稼働日がありません");
  });

  it("部署を選ぶと、在籍している全員に登録する", async () => {
    const department = await db.department.findFirstOrThrow({ where: { name: "製造部" } });
    const date = calendar.shift(today, 20);
    const input = { target: `D:${department.id}`, from: date, to: date, days: "WORKING", notes: "棚卸" };
    await setShifts(hr, setShiftsSchema.parse({ ...input, pattern: "OFF" }));
    const members = await db.employee.count({ where: { departmentId: department.id, retirementDate: null } });
    const workDate = fromIsoDate(date);
    expect(await db.employeeShift.count({ where: { workDate, workPatternId: null } })).toBe(members);
    await setShifts(hr, setShiftsSchema.parse({ ...input, pattern: "USUAL" }));
    expect(await db.employeeShift.count({ where: { workDate } })).toBe(0);
  });
});

describe("休暇の申請", () => {
  /** ほかのテストが触れない、再来月の月曜日からの 1 週間。休業日のない週を選ぶ */
  const nextMonth = addMonths(today.slice(0, 7), 2);
  const range = monthRange(nextMonth);
  const monday = datesBetween(range.from, range.to).find(
    (date) =>
      new Date(date).getUTCDay() === 1 &&
      datesBetween(date, addCalendarDays(date, 7)).filter((row) => calendar.isWorking(row)).length === 6,
  )!;
  const friday = addCalendarDays(monday, 4);
  const nextMonday = addCalendarDays(monday, 7);

  const input = (startDate: string, endDate = startDate, values: Partial<Record<string, string>> = {}) =>
    leaveRequestSchema.parse({
      employeeId: workerId,
      type: "PAID_LEAVE",
      startDate,
      endDate,
      reason: "帰省",
      ...values,
    });
  const target = async (id: string) => {
    const { version } = await db.leaveRequest.findUniqueOrThrow({ where: { id } });
    return { id, version };
  };
  const recordsOf = (id: string) =>
    db.attendanceRecord.findMany({ where: { leaveRequestId: id }, orderBy: { workDate: "asc" } });

  it("入力の誤りを、登録する前に知らせる", () => {
    expect(() => input(friday, monday)).toThrow("開始日以降");
    expect(() => input(monday, friday, { type: "HALF_LEAVE" })).toThrow("1日ずつ");
    expect(() => input(monday, addCalendarDays(monday, 40))).toThrow("31日以内");
  });

  it("承認すると稼働日だけに記録し、取り消すと元に戻す", async () => {
    await expect(leave.requestLeave(planner, input(friday, nextMonday))).rejects.toThrow("ほかの社員");
    await expect(leave.requestLeave(worker, input(addCalendarDays(friday, 1)))).rejects.toThrow("勤務する日がありません");
    const { id } = await leave.requestLeave(worker, input(friday, nextMonday));
    expect(await recordsOf(id), "承認するまでは、勤怠に反映しない").toEqual([]);
    await expect(leave.requestLeave(worker, input(nextMonday))).rejects.toThrow("期間が重なる申請");
    expect((await listLeaveRequestsIn({ month: nextMonth, employeeId: workerId, status: "PENDING" })).map((row) => row.id)).toEqual([id]);

    const { version } = await target(id);
    await leave.approveLeave(hr, { id, version });
    await expect(leave.approveLeave(management, { id, version })).rejects.toThrow("ほかの利用者");
    const row = await db.leaveRequest.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "APPROVED", approvedById: hr.actor.id });
    expect(String(row.days)).toBe("2");
    expect((await recordsOf(id)).map((record) => [toIsoDate(record.workDate), record.type])).toEqual([
      [friday, "PAID_LEAVE"],
      [nextMonday, "PAID_LEAVE"],
    ]);

    // 申請と食い違う変更は、申請の取消で行う
    for (const type of ["ABSENCE", "DELETE"]) {
      const context = punch(hr, friday, "18:00");
      await expect(corrections.correctAttendance(context, day(workerId, friday, { type }))).rejects.toThrow(
        "先に休暇の申請を取り消して",
      );
    }
    const off = { target: workerId, from: friday, to: friday, pattern: "OFF", days: "WORKING", notes: "" };
    await expect(setShifts(hr, setShiftsSchema.parse(off))).rejects.toThrow("休暇を取る予定です");

    await leave.cancelLeave(worker, await target(id), "予定の変更");
    expect(await recordsOf(id)).toEqual([]);
    expect(await db.leaveRequest.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "CANCELLED",
      cancelReason: "予定の変更",
    });
    expect(await db.auditLog.count({ where: { entityType: "leaveRequest", entityId: id } })).toBe(3);
    await expect(leave.cancelLeave(worker, await target(id), "もう一度")).rejects.toThrow("承認待ちか承認済");
  });

  it("休業日に登録した勤務で休暇を取ると、取り消すまで、その日を休みに戻せない", async () => {
    const saturday = addCalendarDays(friday, 1);
    const pattern = await db.workPattern.findUniqueOrThrow({ where: { code: "EARLY" } });
    const shift = { target: workerId, from: saturday, to: saturday, pattern: pattern.id, days: "ALL", notes: "" };
    await setShifts(hr, setShiftsSchema.parse(shift));
    const { id } = await leave.requestLeave(worker, input(saturday));
    await leave.approveLeave(hr, await target(id));
    const usual = setShiftsSchema.parse({ ...shift, pattern: "USUAL" });
    await expect(setShifts(hr, usual)).rejects.toThrow("休暇を取る予定です");
    await leave.cancelLeave(worker, await target(id), "試験の終了");
    await setShifts(hr, usual);
    expect(await db.employeeShift.count({ where: { employeeId: workerId, workDate: fromIsoDate(saturday) } })).toBe(0);
  });

  it("自分の休暇は承認できず、却下した期間は申請し直せる", async () => {
    const hrId = await employeeOf(hr.actor.id);
    const own = await leave.requestLeave(hr, input(monday, monday, { employeeId: hrId }));
    await expect(leave.approveLeave(hr, await target(own.id))).rejects.toThrow("自分が申請したもの");
    await leave.rejectLeave(management, await target(own.id), "繁忙期のため");
    expect(await db.leaveRequest.findUniqueOrThrow({ where: { id: own.id } })).toMatchObject({
      status: "REJECTED",
      rejectionReason: "繁忙期のため",
    });
    const again = await leave.requestLeave(hr, input(monday, monday, { employeeId: hrId }));
    await leave.cancelLeave(hr, await target(again.id), "試験の終了");
  });

  it("同時に申請しても、重なる休暇は 1 件しか登録できない", async () => {
    const results = await Promise.allSettled([
      leave.requestLeave(worker, input(monday, friday)),
      leave.requestLeave(worker, input(friday, nextMonday)),
    ]);
    const done = results.flatMap((result) => (result.status === "fulfilled" ? [result.value.id] : []));
    expect(done).toHaveLength(1);
    await leave.cancelLeave(worker, await target(done[0]!), "試験の終了");
  });

  it("半日の休暇は出勤した日にも付けられ、取り消すと出勤に戻る。終日の休暇は付けられない", async () => {
    const warehouseId = await employeeOf(warehouse.actor.id);
    const date = workingDays[5]!;
    await corrections.correctAttendance(hr, day(warehouseId, date, { startTime: "13:00", breakMinutes: "0" }));
    const request = (type: string) => leave.requestLeave(warehouse, input(date, date, { employeeId: warehouseId, type }));
    await expect(request("PAID_LEAVE")).rejects.toThrow("既に勤怠を記録しています");
    const { id } = await request("HALF_LEAVE");
    await leave.approveLeave(hr, await target(id));
    const [record] = await recordsOf(id);
    expect(record).toMatchObject({ type: "HALF_LEAVE", clockInAt: timeOn(date, "13:00") });
    await leave.cancelLeave(warehouse, await target(id), "取得しなかった");
    const key = { employeeId: warehouseId, workDate: record!.workDate };
    expect(await db.attendanceRecord.findUniqueOrThrow({ where: { employeeId_workDate: key } })).toMatchObject({
      type: "WORK",
      leaveRequestId: null,
      clockInAt: timeOn(date, "13:00"),
    });
  });

  it("締めた月の休暇は、承認も取消もできない", async () => {
    const { id } = await leave.requestLeave(worker, input(monday));
    const sheet = await db.attendanceMonth.upsert({
      where: { employeeId_month: { employeeId: workerId, month: fromIsoDate(`${nextMonth}-01`) } },
      create: { employeeId: workerId, month: fromIsoDate(`${nextMonth}-01`), status: "APPROVED" },
      update: { status: "APPROVED" },
    });
    const setStatus = (status: "OPEN" | "APPROVED") => db.attendanceMonth.update({ where: { id: sheet.id }, data: { status } });
    await expect(leave.approveLeave(hr, await target(id))).rejects.toThrow("承認済のため、変更できません");
    await setStatus("OPEN");
    await leave.approveLeave(hr, await target(id));
    await setStatus("APPROVED");
    await expect(leave.cancelLeave(worker, await target(id), "予定の変更")).rejects.toThrow("承認済のため、変更できません");
    expect(await recordsOf(id)).toHaveLength(1);
    await setStatus("OPEN");
    await leave.cancelLeave(worker, await target(id), "試験の終了");
  });

  it("付与した日数を超える有給休暇は取れず、使った付与は取り消せない", async () => {
    const employeeId = await employeeOf(planner.actor.id);
    await db.leaveGrant.deleteMany({ where: { employeeId } });
    const request = (type: string) => leave.requestLeave(planner, input(monday, friday, { employeeId, type }));
    await expect(request("PAID_LEAVE")).rejects.toThrow("有給休暇の残りが足りません");
    const special = await request("SPECIAL_LEAVE");
    await leave.cancelLeave(planner, await target(special.id), "特別休暇は、有給休暇を使わない");

    const grant = (days: string) =>
      grants.grantLeave(hr, leaveGrantSchema.parse({ employeeId, grantedOn: today, days, notes: "" }));
    await grant("5");
    await expect(grant("5")).rejects.toThrow("既に付与しています");
    const { id } = await request("PAID_LEAVE");
    const account = (await findLeaveAccount(employeeId))!;
    expect(account.balance).toMatchObject({ remaining: 0, shortage: 0 });
    const another = input(nextMonday, nextMonday, { employeeId, type: "PAID_LEAVE" });
    await expect(leave.requestLeave(planner, another)).rejects.toThrow("有給休暇の残りが足りません");
    const row = await db.leaveGrant.findFirstOrThrow({ where: { employeeId } });
    await expect(grants.removeLeaveGrant(hr, row)).rejects.toThrow("既に休暇を取っているか申請しているため");
    await leave.cancelLeave(planner, await target(id), "試験の終了");
    await grants.removeLeaveGrant(hr, row);

    // まとめて付与すると、入社日から決まる日数に戻る
    await grants.grantStatutoryLeave(hr);
    expect((await findLeaveAccount(employeeId))!.balance.remaining).toBeGreaterThanOrEqual(20);
    expect((await grants.grantStatutoryLeave(hr)).message).toContain("付与する日になった社員はいません");
  });
});
