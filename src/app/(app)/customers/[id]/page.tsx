import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { DetailCard, RelatedCard, RelatedLink } from "@/components/common/detail-card";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { removeCustomerAction, setCustomerActiveAction } from "@/features/customers/actions";
import {
  getCustomer,
  listCustomerProducts,
  listRecentInvoices,
  listRecentQuotations,
  listRecentSalesOrders,
} from "@/features/customers/queries";
import { SALES_RECOGNITION_LABELS, TAX_ROUNDING_LABELS } from "@/features/customers/schema";
import { InvoiceStatusBadge } from "@/features/invoices/invoice-status";
import { QuotationStatusBadge } from "@/features/quotations/quotation-status";
import { getCreditStatus } from "@/features/sales-orders/credit";
import { SalesOrderStatusBadge } from "@/features/sales-orders/sales-order-status";
import { formatDate, formatDateTime, formatYen } from "@/lib/format";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "得意先の詳細" };

export default async function CustomerDetailPage({ params }: PageProps<"/customers/[id]">) {
  const user = await requirePermission("customers.view");
  const customer = await findByRouteId(params, getCustomer);
  const [products, quotations, orders, invoices, credit] = await Promise.all([
    user.permissions.has("products.view") ? listCustomerProducts(customer.id) : null,
    user.permissions.has("quotations.view") ? listRecentQuotations(customer.id) : null,
    user.permissions.has("salesOrders.view") ? listRecentSalesOrders(customer.id) : null,
    user.permissions.has("invoices.view") ? listRecentInvoices(customer.id) : null,
    getCreditStatus(db, customer.id),
  ]);

  return (
    <>
      <PageHeader
        title={customer.name}
        description={customer.nameKana}
        trail={[{ label: "マスタ管理" }, { label: "得意先", href: "/customers" }]}
        actions={
          user.permissions.has("customers.edit") && (
            <MasterActions
              id={customer.id}
              name={customer.name}
              isActive={customer.isActive}
              basePath="/customers"
              stopLabel="取引停止"
              stopDescription="製品などの登録画面で選べなくなります。これまでの取引の記録は残り、あとから再開できます。"
              setActive={setCustomerActiveAction}
              remove={removeCustomerAction}
            />
          )
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="基本情報"
          aside={
            <ActiveBadge isActive={customer.isActive} activeLabel="取引中" inactiveLabel="取引停止" />
          }
          items={[
            ["得意先コード", customer.code],
            ["住所", `〒${customer.postalCode}\n${customer.address}`],
            ["電話番号", customer.phone],
            ["FAX番号", customer.fax],
            ["先方担当者", [customer.contactDepartment, customer.contactName].filter(Boolean).join(" ")],
            ["メールアドレス", customer.email],
            [
              "営業担当",
              customer.salesRep && (
                <RelatedLink
                  href={`/employees/${customer.salesRep.id}`}
                  allowed={user.permissions.has("employees.view")}
                >
                  {customer.salesRep.name}
                </RelatedLink>
              ),
            ],
            ["備考", customer.notes],
            ["最終更新", formatDateTime(customer.updatedAt)],
          ]}
        />
        <div className="space-y-5">
          <DetailCard
            title="取引条件"
            items={[
              ["支払条件", formatPaymentTerms(customer)],
              ["消費税の端数処理", TAX_ROUNDING_LABELS[customer.taxRounding]],
              ["売上計上基準", SALES_RECOGNITION_LABELS[customer.salesRecognition]],
              ["与信限度額", credit.limit ? formatYen(credit.limit) : "限度額なし"],
            ]}
          />
          <DetailCard
            title="与信の使用状況(税込)"
            aside={
              user.permissions.has("invoices.view") && (
                <RelatedLink href={`/invoices/receivables/${customer.id}`} allowed>
                  売掛金元帳
                </RelatedLink>
              )
            }
            items={[
              ["未出荷の受注", formatYen(credit.openOrders)],
              ["出荷済で未請求", formatYen(credit.unbilled)],
              ["請求済で未入金", formatYen(credit.receivable)],
              ["使用額の合計", <strong key="used">{formatYen(credit.used)}</strong>],
              ...(credit.limit
                ? ([
                    [
                      "残りの枠",
                      <span key="rest" className={credit.used.gt(credit.limit) ? "font-bold text-destructive" : undefined}>
                        {formatYen(credit.limit.sub(credit.used))}
                      </span>,
                    ],
                  ] as const)
                : []),
            ]}
          />
          {invoices && (
            <RelatedCard
              title="最近の請求"
              emptyText="この得意先への請求はありません。"
              rows={invoices.map((row) => ({
                id: row.id,
                href: `/invoices/${row.id}`,
                code: row.number,
                name: `${formatDate(row.closingDate)}締め ${formatYen(row.totalAmount)}`,
                note: <InvoiceStatusBadge invoice={row} />,
              }))}
            />
          )}
          {quotations && (
            <RelatedCard
              title="最近の見積"
              emptyText="この得意先への見積はありません。"
              aside={
                user.permissions.has("quotations.edit") &&
                customer.isActive && (
                  <RelatedLink href={`/quotations/new?customer=${customer.id}`} allowed>
                    見積を作成
                  </RelatedLink>
                )
              }
              rows={quotations.map((row) => ({
                id: row.id,
                href: `/quotations/${row.id}`,
                code: row.number,
                name: row.subject,
                note: <QuotationStatusBadge status={row.status} />,
              }))}
            />
          )}
          {orders && (
            <RelatedCard
              title="最近の受注"
              emptyText="この得意先からの受注はありません。"
              aside={
                user.permissions.has("salesOrders.edit") &&
                customer.isActive && (
                  <RelatedLink href={`/sales-orders/new?customer=${customer.id}`} allowed>
                    受注を登録
                  </RelatedLink>
                )
              }
              rows={orders.map((row) => ({
                id: row.id,
                href: `/sales-orders/${row.id}`,
                code: row.number,
                name: row.subject,
                note: <SalesOrderStatusBadge status={row.status} />,
              }))}
            />
          )}
          {products && (
            <RelatedCard
              title={`この得意先向けの製品(${products.length}件)`}
              emptyText="この得意先を指定した製品はありません。"
              rows={products.map((product) => ({
                id: product.itemId,
                href: `/products/${product.itemId}`,
                code: product.item.code,
                name: product.item.name,
                note: product.item.isActive ? product.drawingNumber : "使用停止",
              }))}
            />
          )}
        </div>
      </div>
    </>
  );
}
