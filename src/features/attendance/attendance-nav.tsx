import { SubNav } from "@/components/common/sub-nav";

export const AttendanceNav = ({ current }: { current: string }) => (
  <SubNav
    label="勤怠の画面"
    current={current}
    items={[
      { href: "/attendance", label: "月ごとの集計" },
      { href: "/attendance/daily", label: "日ごとの記録" },
      { href: "/attendance/corrections", label: "勤怠の修正" },
      { href: "/attendance/work-time", label: "工数との照合" },
    ]}
  />
);

export const LeaveNav = ({ current }: { current: string }) => (
  <SubNav
    label="休暇の画面"
    current={current}
    items={[
      { href: "/leaves", label: "休暇の申請" },
      { href: "/leaves/balances", label: "有給休暇の残日数" },
    ]}
  />
);
