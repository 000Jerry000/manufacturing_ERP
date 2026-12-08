import { SubNav } from "@/components/common/sub-nav";

export const ScheduleNav = ({ current }: { current: string }) => (
  <SubNav
    label="勤務予定の画面"
    current={current}
    items={[
      { href: "/schedules", label: "勤務予定" },
      { href: "/schedules/patterns", label: "勤務パターン" },
    ]}
  />
);
