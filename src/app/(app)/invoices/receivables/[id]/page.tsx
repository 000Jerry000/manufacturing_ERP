import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterBar, FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ledgerDescription } from "@/features/invoices/columns";
import { getReceivableLedger } from "@/features/invoices/queries";
import { ledgerSchema } from "@/features/invoices/schema";
import { formatDate, formatYen } from "@/lib/format";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "売掛金元帳" };

export default async function LedgerPage({ params, searchParams }: PageProps<"/invoices/receivables/[id]">) {
  const { permissions } = await requirePermission("invoices.view");
  const customer = await findByRouteId(params, (id) => db.customer.findUnique({ where: { id } }));
  const period = ledgerSchema.parse(await searchParams);
  const ledger = await getReceivableLedger(customer.id, period);
  const path = `/invoices/receivables/${customer.id}`;

  return (
    <>
      <PageHeader
        title={customer.name}
        description={`売掛金元帳(${formatPaymentTerms(customer)})`}
        trail={[
          { label: "請求・入金" },
          { label: "請求", href: "/invoices" },
          { label: "売掛金", href: "/invoices/receivables" },
        ]}
        actions={
          <>
            <ExportButtons path={`${path}/export`} params={period} />
            {permissions.has("payments.edit") && (
              <Button asChild>
                <Link href={`/payments/new?customer=${customer.id}`}>
                  <Plus />
                  入金を登録
                </Link>
              </Button>
            )}
          </>
        }
      />
      <FilterBar pathname={path} state={period} keep={[]}>
        <FilterField id="from" label="日付(から)">
          <Input id="from" name="from" type="date" defaultValue={period.from} className="w-40" />
        </FilterField>
        <FilterField id="to" label="日付(まで)">
          <Input id="to" name="to" type="date" defaultValue={period.to} className="w-40" />
        </FilterField>
      </FilterBar>
      <TableCard
        className="rounded-t-none"
        title={`元帳(${ledger.rows.length}件)`}
        aside={
          <span className="text-sm text-muted-foreground">
            {period.from && `前からの繰越 ${formatYen(ledger.carried)} / `}残高{" "}
            <strong className="text-base text-foreground tabular-nums">{formatYen(ledger.closing)}</strong>
          </span>
        }
        rows={ledger.rows}
        rowKey={(row) => row.id}
        empty="この期間の請求と入金はありません。"
        columns={[
          { label: "日付", value: (row) => formatDate(row.entryDate) },
          { label: "内容", value: ledgerDescription },
          {
            label: "伝票番号",
            value: (row) =>
              row.invoice ? (
                <RelatedLink href={`/invoices/${row.invoice.id}`} allowed>
                  {row.invoice.number}
                </RelatedLink>
              ) : (
                row.payment && (
                  <RelatedLink href={`/payments/${row.payment.id}`} allowed={permissions.has("payments.view")}>
                    {row.payment.number}
                  </RelatedLink>
                )
              ),
          },
          { label: "請求", align: "right", value: (row) => (row.type === "INVOICE" ? formatYen(row.amount) : "") },
          {
            label: "入金",
            align: "right",
            value: (row) => (row.type === "INVOICE" ? "" : formatYen(row.amount.neg())),
          },
          { label: "残高", align: "right", value: (row) => <span className="font-bold">{formatYen(row.balance)}</span> },
        ]}
      />
    </>
  );
}
