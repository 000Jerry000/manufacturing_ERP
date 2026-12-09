import { Coffee, LogIn, LogOut, Play } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { StatusBadge } from "@/components/common/status-badge";
import { clockInAction, clockOutAction, endBreakAction, startBreakAction } from "@/features/attendance/actions";
import { clockTime } from "@/features/attendance/columns";
import { getClockState } from "@/features/attendance/queries";
import { ATTENDANCE_TYPE_LABELS, hasTimes } from "@/features/attendance/schema";
import { formatDate, toIsoDate } from "@/lib/format";

/** 出勤・休憩・退勤の打刻。ログイン中の本人の分だけを扱う */
export async function ClockCard({ employeeId, showLink = false }: { employeeId: string; showLink?: boolean }) {
  const { open, today } = await getClockState(employeeId);
  const record = open ?? today;
  const openBreak = open?.breaks.find((row) => !row.endedAt);
  const isOff = !!record && !hasTimes(record.type);
  const state = openBreak
    ? ({ label: "休憩中", tone: "warning" } as const)
    : open
      ? ({ label: "出勤中", tone: "info" } as const)
      : isOff
        ? ({ label: ATTENDANCE_TYPE_LABELS[record.type], tone: "info" } as const)
        : record?.clockOutAt
          ? ({ label: "退勤済", tone: "success" } as const)
          : ({ label: "未出勤", tone: "neutral" } as const);
  const workDate = record && toIsoDate(record.workDate);
  const isOvernight = open && open.id !== today?.id;

  return (
    <section
      aria-label="打刻"
      className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-2.5 shadow-panel"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
        <p className="text-[13px] tabular-nums">
          {record?.clockInAt && workDate ? (
            <>
              {isOvernight && `${formatDate(open.workDate)} `}
              出勤 <strong>{clockTime(workDate, record.clockInAt)}</strong>
              {record.breaks.map((row) => (
                <span key={row.id}>
                  <span className="mx-2 text-muted-foreground">/</span>
                  休憩 <strong>{clockTime(workDate, row.startedAt)}</strong>〜<strong>{clockTime(workDate, row.endedAt)}</strong>
                </span>
              ))}
              {record.clockOutAt && (
                <>
                  <span className="mx-2 text-muted-foreground">/</span>
                  退勤 <strong>{clockTime(workDate, record.clockOutAt)}</strong>
                </>
              )}
            </>
          ) : (
            <span className="text-muted-foreground">
              {isOff ? "今日は休みとして登録しています。" : "今日の出勤はまだ記録していません。"}
            </span>
          )}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {showLink && (
          <Link href="/my-attendance" className="px-2 text-[13px] text-link hover:underline">
            自分の勤怠
          </Link>
        )}
        {openBreak ? (
          <ActionButton action={endBreakAction} input={{}} variant="default" success="休憩の終了を記録しました">
            <Play />
            休憩終了
          </ActionButton>
        ) : open ? (
          <>
            <ActionButton action={startBreakAction} input={{}} success="休憩の開始を記録しました">
              <Coffee />
              休憩開始
            </ActionButton>
            <ActionButton action={clockOutAction} input={{}} variant="default" success="退勤を記録しました">
              <LogOut />
              退勤
            </ActionButton>
          </>
        ) : (
          !isOff &&
          !record?.clockInAt && (
            <ActionButton action={clockInAction} input={{}} variant="default" success="出勤を記録しました">
              <LogIn />
              出勤
            </ActionButton>
          )
        )}
      </div>
    </section>
  );
}
