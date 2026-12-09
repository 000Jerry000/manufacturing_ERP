import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { InvoiceNav } from "@/features/invoices/invoice-nav";
import { listReceivables } from "@/features/invoices/queries";
import { formatDate, formatYen } from "@/lib/format";
import { sum } from "@/lib/money";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "売掛金" };

export default async function ReceivablesPage() {
  const { permissions } = await requirePermission("invoices.view");
  const rows = await listReceivables();

  return (
    <>
      <PageHeader
        title="売掛金"
        description="得意先ごとの売掛金の残高です。支払期限を過ぎた金額が大きい順に並んでいます。"
        trail={[{ label: "請求", href: "/invoices" }]}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/reports/accounts-receivable">支払期限からの日数で見る</Link>
            </Button>
            <ExportButtons path="/invoices/receivables/export" />
          </>
        }
      />
      <InvoiceNav current="/invoices/receivables" permissions={permissions} />
      <TableCard
        title={`売掛金(${rows.length}社、残高 ${formatYen(sum(rows.map((row) => row.balance)))})`}
        rows={rows}
        rowKey={(row) => row.customerId}
        empty="売掛金の残っている得意先はありません。"
        columns={[
          {
            label: "得意先",
            value: (row) => (
              <PrimaryLink href={`/invoices/receivables/${row.customerId}`}>
                <span className="mr-2 tabular-nums">{row.code}</span>
                {row.name}
              </PrimaryLink>
            ),
          },
          {
            label: "売掛金の残高",
            align: "right",
            value: (row) => <span className="font-bold">{formatYen(row.balance)}</span>,
          },
          { label: "未入金の請求", align: "right", value: (row) => formatYen(row.outstanding) },
          {
            label: "うち期限超過",
            align: "right",
            value: (row) =>
              row.overdue.isZero() ? (
                "–"
              ) : (
                <span className="font-bold text-destructive">{formatYen(row.overdue)}</span>
              ),
          },
          { label: "最も早い支払期限", value: (row) => (row.oldestDue ? formatDate(row.oldestDue) : "–") },
          {
            label: "未消込の入金",
            align: "right",
            value: (row) => (row.unapplied.isZero() ? "–" : formatYen(row.unapplied)),
          },
          permissions.has("payments.edit") && {
            label: "操作",
            align: "action",
            value: (row) => (
              <Button size="sm" variant="outline" asChild>
                <Link href={`/payments/new?customer=${row.customerId}`}>
                  <Plus />
                  入金を登録
                </Link>
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}
