import { StatusBadge } from "@/components/common/status-badge";

export function UserStatus({ isActive, mustChangePassword }: { isActive: boolean; mustChangePassword: boolean }) {
  if (!isActive) return <StatusBadge tone="neutral">利用停止</StatusBadge>;
  if (mustChangePassword) return <StatusBadge tone="warning">仮パスワード</StatusBadge>;
  return <StatusBadge tone="success">利用中</StatusBadge>;
}
