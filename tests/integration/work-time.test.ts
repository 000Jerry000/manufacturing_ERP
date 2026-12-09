import { afterAll, describe, expect, it } from "vitest";
import * as corrections from "@/features/attendance/correction-service";
import * as leave from "@/features/attendance/leave-service";
import { correctionSchema, leaveRequestSchema } from "@/features/attendance/schema";
import * as attendance from "@/features/attendance/service";
import { getWorkTimeReconciliation } from "@/features/attendance/work-time-queries";
import { finishWorkSchema, workLogSchema } from "@/features/work-logs/schema";
import * as work from "@/features/work-logs/service";
import { timeOn } from "@/lib/work-calendar";
import { db } from "@/server/db";
import { contextFor } from "../support/actors";
import { planner, releasedPlan, today } from "../support/flows";
import { orderOf } from "../support/shopfloor";
import { calendar, newWorker, newWorkshop } from "../support/workshop";

afterAll(() => db.$disconnect());

const hr = await contextFor("hr");
const person = await newWorker("照合 一郎");
const shop = await newWorkshop();
const order = await orderOf(await releasedPlan(shop.shaft, "10"));
const operationId = order.operations[0]!.id;
// 今日より前の、別々の稼働日
const [first, second, third] = [3, 4, 5].map((days) => calendar.shift(today, -days)) as [string, string, string];

const record = (workDate: string, startTime: string, endTime: string) =>
  work.recordWork(
    person,
    workLogSchema.parse({
      operationId,
      employeeId: "",
      workType: "SETUP",
      workDate,
      startTime,
      endTime,
      breakMinutes: "0",
      goodQuantity: "",
      defectQuantity: "",
      defectCategoryId: "",
      complete: "NO",
      notes: "",
    }),
  );
const correct = (workDate: string, values: Partial<Record<string, string>> = {}) =>
  corrections.correctAttendance(
    { ...hr, now: timeOn(today, "00:00") },
    correctionSchema.parse({
      employeeId: person.employeeId,
      workDate,
      type: "WORK",
      startTime: "08:30",
      endTime: "17:30",
      breakMinutes: "60",
      notes: "",
      reason: "打刻の記録もれ",
      ...values,
    }),
  );
const issuesOn = async (date: string) =>
  (await getWorkTimeReconciliation(date.slice(0, 7))).issues.find(
    (row) => row.employeeId === person.employeeId && row.date === date,
  )?.issues ?? [];

describe("工数と勤怠", () => {
  it("勤怠のない日の作業は登録でき、照合で知らせる。勤怠を入れると、作業の外には直せない", async () => {
    await record(first, "08:00", "09:00");
    expect(await issuesOn(first)).toEqual(["NO_RECORD"]);

    await expect(correct(first)).rejects.toThrow("作業の実績が 08:00 から始まっているため、出勤をそれより後にはできません");
    await expect(correct(first, { startTime: "07:30", endTime: "08:30", breakMinutes: "0" })).rejects.toThrow(
      "退勤をそれより前にはできません",
    );
    await expect(correct(first, { type: "ABSENCE" })).rejects.toThrow("作業の実績が 1 件あるため、「欠勤」にはできません");
    await correct(first, { startTime: "07:55" });
    expect(await issuesOn(first)).toEqual([]);

    // 勤怠を入れた日は、出勤から退勤までの間だけ登録できる
    await expect(record(first, "07:00", "07:30")).rejects.toThrow("出勤(07:55)より前の時刻です");
    await expect(record(first, "17:00", "18:00")).rejects.toThrow("退勤(17:30)より後の時刻です");
    await record(first, "16:30", "17:30");

    const summary = (await getWorkTimeReconciliation(first.slice(0, 7))).rows.find(
      (row) => row.employee.id === person.employeeId,
    )!;
    // 7:55〜17:30 から休憩 60 分を引いた 515 分のうち、作業は 120 分
    expect(summary).toMatchObject({ workDays: 1, workMinutes: 120, attendedMinutes: 515, directRate: 23.3, issueDays: 0 });
  });

  it("工数が勤務時間を超える日を知らせ、作業のある日には終日の休暇を承認しない", async () => {
    await correct(second, { startTime: "08:00", endTime: "10:00", breakMinutes: "90" });
    await record(second, "08:00", "09:00");
    expect(await issuesOn(second)).toEqual(["OVER"]);

    await record(third, "10:00", "11:00");
    const { id } = await leave.requestLeave(
      person,
      leaveRequestSchema.parse({
        employeeId: person.employeeId,
        type: "SPECIAL_LEAVE",
        startDate: third,
        endDate: third,
        reason: "慶弔",
      }),
    );
    const { version } = await db.leaveRequest.findUniqueOrThrow({ where: { id } });
    await expect(leave.approveLeave(hr, { id, version })).rejects.toThrow("「特別休暇」にはできません");
  });

  it("工程の完了と、その取消は、その工程で作業した人と、工程を管理する人だけが行える", async () => {
    const other = await newWorker("照合 二郎");
    const refusal = "この工程で作業した人か、工程を管理する人だけ";
    await expect(work.completeOperation(other, { id: operationId })).rejects.toThrow(refusal);
    await expect(work.reopenOperation(other, { id: operationId })).rejects.toThrow(refusal);
    // 作業した本人と、工程を管理する人は、完了の条件の確認に進む
    for (const context of [person, planner]) {
      const error = await work.completeOperation(context, { id: operationId }).catch((caught: Error) => caught);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain(refusal);
    }
  });

  it("作業中のまま退勤はできず、休みの日には作業を始められない", async () => {
    const at = (time: string) => ({ ...person, now: timeOn(today, time) });
    await attendance.clockIn(at("08:00"));
    const { id } = await work.startWork(at("08:10"), { operationId, workType: "SETUP" });
    await expect(attendance.clockOut(at("08:30"))).rejects.toThrow("作業中の記録があります");
    const { version } = await db.workLog.findUniqueOrThrow({ where: { id } });
    await work.finishWork(
      at("08:40"),
      finishWorkSchema.parse({ id, version, breakMinutes: "0", goodQuantity: "", defectQuantity: "", defectCategoryId: "", notes: "", complete: "NO" }),
    );
    await attendance.clockOut(at("08:50"));
    await expect(work.startWork(at("09:00"), { operationId, workType: "SETUP" })).rejects.toThrow(
      "退勤(08:50)より後の時刻です",
    );
  });

  it("出勤の打刻を忘れて作業を始めても、あとから出勤と退勤を打刻でき、出勤前の作業を照合で知らせる", async () => {
    const late = await newWorker("打刻 忘れ");
    const at = (time: string) => ({ ...late, now: timeOn(today, time) });
    const { id } = await work.startWork(at("07:30"), { operationId, workType: "SETUP" });
    const { version } = await db.workLog.findUniqueOrThrow({ where: { id } });
    await work.finishWork(
      at("07:50"),
      finishWorkSchema.parse({ id, version, breakMinutes: "0", goodQuantity: "", defectQuantity: "", defectCategoryId: "", notes: "", complete: "NO" }),
    );
    await attendance.clockIn(at("08:00"));
    // 出勤の打刻はもう変えられないため、退勤を止めない
    await attendance.clockOut(at("17:00"));
    const { issues } = await getWorkTimeReconciliation(today.slice(0, 7));
    expect(issues.find((row) => row.employeeId === late.employeeId && row.date === today)?.issues).toEqual(["OUTSIDE"]);
  });
});
