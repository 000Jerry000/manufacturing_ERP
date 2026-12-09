import { z } from "zod";
import type { StatusTone } from "@/components/common/status-badge";
import type {
  AttendanceCorrectionStatus,
  AttendanceMonthStatus,
  AttendanceType,
  LeaveRequestStatus,
  LeaveType,
} from "@/generated/prisma/enums";
import { enumOf, integer, optionalText, plainText, positiveDecimal, requiredDate, requiredId } from "@/lib/fields";
import { businessToday } from "@/lib/format";
import { listParams } from "@/lib/list-params";
import { datesBetween } from "@/lib/work-calendar";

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

export const CORRECTION_STATUS: Record<AttendanceCorrectionStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: "承認待ち", tone: "warning" },
  APPROVED: { label: "修正済", tone: "success" },
  REJECTED: { label: "却下", tone: "danger" },
  CANCELLED: { label: "取り下げ", tone: "neutral" },
};

/** 修正で選べる区分。休暇は、休暇の申請で登録する */
export const CORRECTION_TYPE_LABELS = {
  WORK: ATTENDANCE_TYPE_LABELS.WORK,
  HALF_LEAVE: ATTENDANCE_TYPE_LABELS.HALF_LEAVE,
  ABSENCE: ATTENDANCE_TYPE_LABELS.ABSENCE,
  DELETE: "記録を消す",
} as const;

const time = z
  .union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時刻の形式で入力してください")])
  .transform((value) => value || null);

export const correctionSchema = z
  .object({
    employeeId: requiredId("社員"),
    workDate: requiredDate("日付"),
    type: enumOf(CORRECTION_TYPE_LABELS, "区分"),
    startTime: time,
    endTime: time,
    breakMinutes: integer("休憩時間", 480),
    notes: optionalText(200),
    reason: plainText.min(1, "修正の理由を入力してください").max(500, "500文字以内で入力してください"),
  })
  // 欠勤と、記録を消す場合は、画面に残っている時刻を使わない。null は、記録を消すことを表す
  .transform(({ type, ...value }) =>
    type === "DELETE"
      ? { ...value, type: null, startTime: null, endTime: null, breakMinutes: 0, notes: "" }
      : type === "ABSENCE"
        ? { ...value, type, startTime: null, endTime: null, breakMinutes: 0 }
        : { ...value, type },
  );

export type CorrectionInput = z.output<typeof correctionSchema>;

export const LEAVE_TYPE_LABELS = {
  PAID_LEAVE: ATTENDANCE_TYPE_LABELS.PAID_LEAVE,
  HALF_LEAVE: ATTENDANCE_TYPE_LABELS.HALF_LEAVE,
  SPECIAL_LEAVE: ATTENDANCE_TYPE_LABELS.SPECIAL_LEAVE,
} satisfies Record<LeaveType, string>;

export const LEAVE_REQUEST_STATUS: Record<LeaveRequestStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: "承認待ち", tone: "warning" },
  APPROVED: { label: "承認済", tone: "success" },
  REJECTED: { label: "却下", tone: "danger" },
  CANCELLED: { label: "取消", tone: "neutral" },
};

/** 一度に申請できる日数。長い休職は、月ごとに分けて申請する */
const MAX_LEAVE_DAYS = 31;

export const leaveRequestSchema = z
  .object({
    employeeId: requiredId("社員"),
    type: enumOf(LEAVE_TYPE_LABELS, "区分"),
    startDate: requiredDate("開始日"),
    endDate: requiredDate("終了日"),
    reason: optionalText(200),
  })
  .superRefine(({ type, startDate, endDate }, context) => {
    const message =
      endDate < startDate
        ? "開始日以降の日付を入力してください"
        : type === "HALF_LEAVE" && endDate !== startDate
          ? "半日有給は、1日ずつ申請してください"
          : datesBetween(startDate, endDate).length > MAX_LEAVE_DAYS
            ? `${MAX_LEAVE_DAYS}日以内で申請してください`
            : null;
    if (message) context.addIssue({ code: "custom", path: ["endDate"], message });
  });

export type LeaveRequestInput = z.output<typeof leaveRequestSchema>;

/** 有給休暇の付与。週の勤務日数が少ない人や、繰り越しの分は、日数を決めて付与する */
export const leaveGrantSchema = z.object({
  employeeId: requiredId("社員"),
  grantedOn: requiredDate("付与日"),
  days: positiveDecimal({ label: "日数", integerDigits: 2, scale: 1 }).refine(
    (value) => /^\d+(\.5)?$/.test(value) && Number(value) <= 40,
    "40日以内で、0.5日単位で入力してください",
  ),
  notes: optionalText(200),
});

export type LeaveGrantInput = z.output<typeof leaveGrantSchema>;

export const monthParams = z.object({ month: listParams.month });

const statuses = Object.keys(ATTENDANCE_MONTH_STATUS) as AttendanceMonthStatus[];

export const attendanceListSchema = monthParams.extend({
  q: listParams.text,
  department: listParams.id,
  status: listParams.choice(["ALL", ...statuses] as ["ALL", ...AttendanceMonthStatus[]], "ALL"),
  sort: listParams.choice(["code", "worked", "overtime"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

type AttendanceListParams = z.output<typeof attendanceListSchema>;

/** 社員を絞り込む条件だけを渡すと、社員番号の順に返す */
export type AttendanceFilter = Pick<AttendanceListParams, "month" | "q" | "department" | "status"> &
  Partial<Pick<AttendanceListParams, "sort" | "dir">>;

const day = listParams.date.transform((value) => value || businessToday());

/** 1 日の勤怠の状況 */
export const DAY_STATE_LABELS = {
  ATTENTION: "確認が必要",
  WORKING: "出勤中",
  LATE: "遅刻",
  EARLY: "早退",
  OVERTIME: "残業・休日勤務",
  OFF: "休暇・欠勤",
} as const;

const dayStates = Object.keys(DAY_STATE_LABELS) as (keyof typeof DAY_STATE_LABELS)[];

export const dailyListSchema = z.object({
  date: day,
  q: listParams.text,
  department: listParams.id,
  state: listParams.choice(["ALL", ...dayStates], "ALL"),
});

export type DailyListParams = z.output<typeof dailyListSchema>;

const correctionStatuses = Object.keys(CORRECTION_STATUS) as AttendanceCorrectionStatus[];

export const correctionListSchema = z.object({
  q: listParams.text,
  department: listParams.id,
  status: listParams.choice(["ALL", ...correctionStatuses], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["createdAt", "workDate"], "createdAt"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type CorrectionListParams = z.output<typeof correctionListSchema>;

const leaveStatuses = Object.keys(LEAVE_REQUEST_STATUS) as LeaveRequestStatus[];
const leaveTypes = Object.keys(LEAVE_TYPE_LABELS) as LeaveType[];

export const leaveListSchema = z.object({
  q: listParams.text,
  department: listParams.id,
  type: listParams.choice(["ALL", ...leaveTypes], "ALL"),
  status: listParams.choice(["ALL", ...leaveStatuses], "ALL"),
  from: listParams.date,
  to: listParams.date,
  sort: listParams.choice(["startDate", "createdAt", "days"], "startDate"),
  dir: listParams.direction("desc"),
  page: listParams.page,
  size: listParams.size,
});

export type LeaveListParams = z.output<typeof leaveListSchema>;

export const leaveBalanceListSchema = z.object({
  q: listParams.text,
  department: listParams.id,
  /** 年 5 日の取得が終わっていない人だけ */
  state: listParams.choice(["ALL", "OBLIGATION", "NONE"], "ALL"),
});

export type LeaveBalanceListParams = z.output<typeof leaveBalanceListSchema>;
