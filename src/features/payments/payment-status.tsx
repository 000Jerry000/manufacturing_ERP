import { StatusBadge } from "@/components/common/status-badge";
import { paymentStatusOf } from "@/features/payments/queries";
import { PAYMENT_STATUS } from "@/features/payments/schema";

export function PaymentStatusBadge({ payment }: { payment: Parameters<typeof paymentStatusOf>[0] }) {
  const { label, tone } = PAYMENT_STATUS[paymentStatusOf(payment)];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
