import type { Metadata } from "next";
import { ActiveBadge } from "@/components/common/active-badge";
import { DetailCard, RelatedCard, RelatedLink } from "@/components/common/detail-card";
import { MasterActions } from "@/components/common/master-actions";
import { PageHeader } from "@/components/common/page-header";
import { removeCustomerAction, setCustomerActiveAction } from "@/features/customers/actions";
import { getCustomer, listCustomerProducts } from "@/features/customers/queries";
import { SALES_RECOGNITION_LABELS, TAX_ROUNDING_LABELS } from "@/features/customers/schema";
import { formatDateTime, formatYen } from "@/lib/format";
import { formatPaymentTerms } from "@/lib/payment-terms";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "得意先の詳細" };

export default async function CustomerDetailPage({ params }: PageProps<"/customers/[id]">) {
  const user = await requirePermission("customers.view");
  const customer = await findByRouteId(params, getCustomer);
  const products = user.permissions.has("products.view")
    ? await listCustomerProducts(customer.id)
    : null;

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
              ["与信限度額", customer.creditLimit ? formatYen(customer.creditLimit) : "限度額なし"],
            ]}
          />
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
