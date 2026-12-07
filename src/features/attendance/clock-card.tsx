import { LogIn, LogOut } from "lucide-react";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { StatusBadge } from "@/components/common/status-badge";
import { clockInAction, clockOutAction } from "@/features/attendance/actions";
import { clockTime } from "@/features/attendance/columns";
import { getClockState } from "@/features/attendance/queries";
import { ATTENDANCE_TYPE_LABELS, hasTimes } from "@/features/attendance/schema";
import { formatDate, toIsoDate } from "@/lib/format";

/** 出勤と退勤の打刻。ログイン中の本人の分だけを扱う */
export async function ClockCard({ employeeId, showLink = false }: { employeeId: string; showLink?: boolean }) {
  const { open, today } = await getClockState(employeeId);
  const record = open ?? today;
  const isOff = !!record && !hasTimes(record.type);
  const state = open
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
      className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
        <p className="text-sm tabular-nums">
          {record?.clockInAt && workDate ? (
            <>
              {isOvernight && `${formatDate(open.workDate)} `}
              出勤 <strong>{clockTime(workDate, record.clockInAt)}</strong>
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
          <Link href="/my-attendance" className="px-2 text-sm text-primary hover:underline">
            自分の勤怠
          </Link>
        )}
        {open ? (
          <ActionButton action={clockOutAction} input={{}} variant="default" success="退勤を記録しました">
            <LogOut />
            退勤
          </ActionButton>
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
