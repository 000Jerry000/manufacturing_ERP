import type { Metadata } from "next";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { Input } from "@/components/ui/input";
import { ClosingForm } from "@/features/invoices/closing-form";
import { InvoiceNav } from "@/features/invoices/invoice-nav";
import { listBillingTargets } from "@/features/invoices/queries";
import { closingSchema } from "@/features/invoices/schema";
import { businessToday } from "@/lib/format";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "締め処理" };

export default async function ClosingPage({ searchParams }: PageProps<"/invoices/closing">) {
  const { permissions } = await requirePermission("invoices.view");
  const today = businessToday();
  const { date } = closingSchema.parse(await searchParams);
  // 先の日付を指定しても、まだ来ていない締日では請求しない
  const baseDate = date && date < today ? date : today;
  const targets = await listBillingTargets(baseDate);

  return (
    <>
      <PageHeader
        title="締め処理"
        description="基準日までに締日が来た得意先の売上をまとめ、請求を作成します。締日のあとに計上した売上は、次の締日に含めます。"
      trail={[{ label: "請求", href: "/invoices" }]}
        />
      <InvoiceNav current="/invoices/closing" permissions={permissions} />
      <FilterBar pathname="/invoices/closing" state={{ date: baseDate }} keep={[]}>
        <FilterField id="date" label="基準日">
          <Input id="date" name="date" type="date" defaultValue={baseDate} max={today} className="w-40" />
        </FilterField>
      </FilterBar>
      <ClosingForm
        key={baseDate}
        today={today}
        canCreate={permissions.has("invoices.edit")}
        rows={targets.map((row) => ({
          ...row,
          subtotal: row.subtotal.toString(),
          taxAmount: row.taxAmount.toString(),
          totalAmount: row.totalAmount.toString(),
          salesHref: permissions.has("sales.view")
            ? `/sales?${new URLSearchParams({ q: row.code, status: "UNBILLED", to: row.closingDate })}`
            : null,
        }))}
      />
    </>
  );
}
