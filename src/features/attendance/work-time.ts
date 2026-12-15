import "server-only";
import { toMinute } from "@/features/attendance/calc";
import { ATTENDANCE_TYPE_LABELS, hasTimes } from "@/features/attendance/schema";
import { loadFlowSetting } from "@/features/settings/service";
import type { Prisma } from "@/generated/prisma/client";
import type { AttendanceType } from "@/generated/prisma/enums";
import { formatDate, formatTime, fromIsoDate } from "@/lib/format";
import { BusinessError } from "@/server/context";

/**
 * 作業の実績(工数)と勤怠の突き合わせ。
 * - 休暇や欠勤の日の作業と、出勤より前・退勤より後の作業は、どちらの側からも登録できない
 * - 勤怠をまだ記録していない日の作業は、あとで勤怠を入力することもあるため登録を認め、照合の画面で知らせる
 * 勤怠と連動しない設定では、どちらも確かめない。
 * 時刻は分単位で比べる(打刻は秒を切り捨てて残す)。
 */

type Tx = Prisma.TransactionClient;
type Employee = { id: string; name: string };
type Attendance = { type: AttendanceType; clockInAt: Date | null; clockOutAt: Date | null };

const fail = (message: string, field: string, detail = message): never => {
  throw new BusinessError(message, { [field]: detail });
};

/** 作業の実績を登録・訂正するときに呼ぶ。終了していない作業は endedAt を null にする */
export async function assertWithinAttendance(
  tx: Tx,
  employee: Employee,
  work: { date: string; startedAt: Date; endedAt: Date | null },
) {
  if (!(await loadFlowSetting(tx)).linksAttendance) return;
  const record = await tx.attendanceRecord.findUnique({
    where: { employeeId_workDate: { employeeId: employee.id, workDate: fromIsoDate(work.date) } },
  });
  if (!record) return;
  const day = `${employee.name}さんの${formatDate(fromIsoDate(work.date))}`;
  if (!hasTimes(record.type)) {
    fail(
      `${day}の勤怠は「${ATTENDANCE_TYPE_LABELS[record.type]}」のため、作業の実績を登録できません。勤怠を確認してください。`,
      "workDate",
    );
  }
  if (record.clockInAt && toMinute(work.startedAt) < record.clockInAt) {
    const message = `出勤(${formatTime(record.clockInAt)})より前の時刻です`;
    fail(`${day}の${message}。勤怠を確認してください。`, "startTime", message);
  }
  if (record.clockOutAt && toMinute(work.endedAt ?? work.startedAt) > record.clockOutAt) {
    const message = `退勤(${formatTime(record.clockOutAt)})より後の時刻です`;
    fail(`${day}の${message}。勤怠を確認してください。`, work.endedAt ? "endTime" : "startTime", message);
  }
}

/**
 * 勤怠を記録・修正するときに呼ぶ。その日の作業の実績が、変更後の勤怠の外にはみ出さないことを確かめる。
 * 記録を消す場合(attendance が null)は、勤怠のない日として照合の画面で知らせる。
 */
export async function assertWorkFits(tx: Tx, employee: Employee, date: string, attendance: Attendance | null) {
  if (!attendance || !(await loadFlowSetting(tx)).linksAttendance) return;
  const logs = await tx.workLog.findMany({
    where: { employeeId: employee.id, workDate: fromIsoDate(date), cancelledAt: null },
    orderBy: { startedAt: "asc" },
    select: { startedAt: true, endedAt: true },
  });
  if (logs.length === 0) return;
  const day = `${employee.name}さんの${formatDate(fromIsoDate(date))}`;
  if (!hasTimes(attendance.type)) {
    fail(
      `${day}には作業の実績が ${logs.length} 件あるため、「${ATTENDANCE_TYPE_LABELS[attendance.type]}」にはできません。先に作業の実績を取り消すか、訂正してください。`,
      "type",
    );
  }
  // 時刻を残さず、時間だけを入力した実績は、出勤と退勤の時刻とは比べない
  const starts = logs.flatMap((log) => (log.startedAt ? [toMinute(log.startedAt)] : []));
  const first = starts.length > 0 ? new Date(Math.min(...starts.map((value) => value.getTime()))) : null;
  if (first && attendance.clockInAt && first < attendance.clockInAt) {
    const message = `作業の実績が ${formatTime(first)} から始まっているため、出勤をそれより後にはできません`;
    fail(`${day}の${message}。`, "startTime", message);
  }
  if (!attendance.clockOutAt) return;
  if (logs.some((log) => log.startedAt && !log.endedAt)) {
    fail(`${employee.name}さんには作業中の記録があります。先に作業の終了を記録してください。`, "endTime");
  }
  const ends = logs.flatMap((log) => (log.endedAt ? [toMinute(log.endedAt).getTime()] : []));
  const last = ends.length > 0 ? new Date(Math.max(...ends)) : null;
  if (last && last > attendance.clockOutAt) {
    const message = `作業の実績が ${formatTime(last)} まであるため、退勤をそれより前にはできません`;
    fail(`${day}の${message}。`, "endTime", message);
  }
}
