import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type { AttendanceMonthStatus, AttendanceType } from "@/generated/prisma/enums";
import { enumOf, integer, optionalText, requiredDate } from "@/lib/fields";
import { listParams } from "@/lib/list-params";

export const ATTENDANCE_TYPE_LABELS: Record<AttendanceType, string> = {
  WORK: "出勤",
  PAID_LEAVE: "有給休暇",
  HALF_LEAVE: "半日有給",
  SPECIAL_LEAVE: "特別休暇",
  ABSENCE: "欠勤",
};

export const ATTENDANCE_TYPE_TONES: Record<AttendanceType, StatusTone> = {
  WORK: "neutral",
  PAID_LEAVE: "info",
  HALF_LEAVE: "info",
  SPECIAL_LEAVE: "info",
  ABSENCE: "danger",
};

export const ATTENDANCE_MONTH_STATUS: Record<AttendanceMonthStatus, { label: string; tone: StatusTone }> = {
  OPEN: { label: "入力中", tone: "neutral" },
  PENDING: { label: "承認待ち", tone: "warning" },
  APPROVED: { label: "承認済", tone: "success" },
};

/** 時刻を入力する区分 */
export const hasTimes = (type: AttendanceType) => type === "WORK" || type === "HALF_LEAVE";

const time = z
  .union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時刻の形式で入力してください")])
  .transform((value) => value || null);

export const attendanceDayKey = z.object({ employeeId: z.uuid(), workDate: requiredDate("日付") });

export const attendanceSchema = attendanceDayKey
  .extend({
    type: enumOf(ATTENDANCE_TYPE_LABELS, "区分"),
    startTime: time,
    endTime: time,
    breakMinutes: integer("休憩時間", 480),
    notes: optionalText(200),
  })
  // 休暇と欠勤では、画面に残っている時刻を使わない
  .transform((value) =>
    hasTimes(value.type) ? value : { ...value, startTime: null, endTime: null, breakMinutes: 0 },
  );

export type AttendanceInput = z.output<typeof attendanceSchema>;

export const monthParams = z.object({ month: listParams.month });

const statuses = Object.keys(ATTENDANCE_MONTH_STATUS) as AttendanceMonthStatus[];

export const attendanceListSchema = monthParams.extend({
  q: listParams.text,
  department: listParams.id,
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...AttendanceMonthStatus[]], "ALL"),
});

export type AttendanceListParams = z.output<typeof attendanceListSchema>;
