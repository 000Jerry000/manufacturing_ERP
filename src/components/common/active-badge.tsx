import { StatusBadge } from "@/components/common/status-badge";

type ActiveBadgeProps = { isActive: boolean; activeLabel: string; inactiveLabel: string };

export function ActiveBadge({ isActive, activeLabel, inactiveLabel }: ActiveBadgeProps) {
  return (
    <StatusBadge tone={isActive ? "success" : "neutral"}>
      {isActive ? activeLabel : inactiveLabel}
    </StatusBadge>
  );
}
