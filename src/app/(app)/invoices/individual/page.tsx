import type { Metadata } from "next";
import Link from "next/link";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { IndividualForm } from "@/features/invoices/individual-form";
import { InvoiceNav } from "@/features/invoices/invoice-nav";
import { getUnbilledSales, listUnbilledCustomers } from "@/features/invoices/queries";
import { individualParams } from "@/features/invoices/schema";
import { saleTypeLabel } from "@/features/sales/columns";
import { businessToday, formatDate, formatYen } from "@/lib/format";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "都度請求" };

export default async function IndividualInvoicePage({ searchParams }: PageProps<"/invoices/individual">) {
  const { permissions } = await requirePermission("invoices.edit");
  const params = individualParams.parse(await searchParams);
  const customer = params.customer ? await getUnbilledSales(params.customer) : null;

  return (
    <>
      <PageHeader
        title="都度請求"
        description="選んだ売上だけを、締日を待たずに請求します。残りの売上は、次の締め処理に含まれます。"
      trail={[{ label: "請求", href: "/invoices" }]}
        />
      <InvoiceNav current="/invoices/individual" permissions={permissions} />
      {customer ? (
        <IndividualForm
          key={customer.id}
          today={businessToday()}
          customer={{
            id: customer.id,
            name: customer.name,
            paymentTerms: formatPaymentTerms(customer),
            closingDay: customer.closingDay,
            paymentMonthOffset: customer.paymentMonthOffset,
            paymentDay: customer.paymentDay,
            taxRounding: customer.taxRounding,
          }}
          // 売上を指定して開いた場合は、その売上への返品と値引も一緒に選ぶ
          initialSaleIds={customer.sales
            .filter((sale) => params.sale && [sale.id, sale.originalId].includes(params.sale))
            .map((sale) => sale.id)}
          sales={customer.sales.map((sale) => ({
            id: sale.id,
            href: permissions.has("sales.view") ? `/sales/${sale.id}` : null,
            number: sale.number,
            type: saleTypeLabel(sale),
            salesDate: formatDate(sale.salesDate),
            orderNumber: sale.salesOrder.number,
            shipmentNumber: sale.shipment?.number ?? "",
            name: sale.lines[0]!.name + (sale.lines.length > 1 ? ` ほか${sale.lines.length - 1}件` : ""),
            amount: sale.amount.toString(),
            lines: sale.lines.map((line) => ({ amount: line.amount.toString(), taxRate: line.taxRate })),
          }))}
        />
      ) : (
        <UnbilledCustomers />
      )}
    </>
  );
}

async function UnbilledCustomers() {
  const customers = await listUnbilledCustomers();
  return (
    <TableCard
      title={`請求していない売上がある得意先(${customers.length}件)`}
      rows={customers}
      rowKey={(row) => row.id}
      empty="請求していない売上はありません。"
      columns={[
        {
          label: "得意先",
          value: (row) => (
            <PrimaryLink href={`/invoices/individual?customer=${row.id}`}>
              <span className="mr-2 tabular-nums">{row.code}</span>
              {row.name}
            </PrimaryLink>
          ),
        },
        { label: "支払条件", value: (row) => formatPaymentTerms(row) },
        { label: "未請求の売上", align: "right", value: (row) => `${row.saleCount}件` },
        { label: "金額(税抜)", align: "right", value: (row) => formatYen(row.amount) },
        {
          label: "請求",
          align: "right",
          value: (row) => (
            <Button size="sm" variant="outline" asChild>
              <Link href={`/invoices/individual?customer=${row.id}`} aria-label={`${row.name}の売上を選ぶ`}>
                売上を選ぶ
              </Link>
            </Button>
          ),
        },
      ]}
    />
  );
}
