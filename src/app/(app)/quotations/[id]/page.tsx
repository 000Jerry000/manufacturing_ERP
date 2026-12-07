import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedCard, RelatedLink } from "@/components/common/detail-card";
import { DocumentTotals } from "@/components/common/document-totals";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { UnitPrice } from "@/components/common/unit-price";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { canViewProductCost } from "@/features/items/access";
import { getQuotation } from "@/features/quotations/queries";
import { QuotationActions } from "@/features/quotations/quotation-actions";
import { QuotationStatusBadge } from "@/features/quotations/quotation-status";
import { quotationStatusOf } from "@/features/quotations/schema";
import { SALES_ORDER_STATUS } from "@/features/sales-orders/schema";
import { businessToday, formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { discountTotal, lineAmount, marginOf, summarizeTax, sum, taxRateLabel } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "見積の詳細" };

export default async function QuotationDetailPage({ params }: PageProps<"/quotations/[id]">) {
  const user = await requirePermission("quotations.view");
  const quotation = await findByRouteId(params, getQuotation);
  const { lines, status } = quotation;
  const showCost = canViewProductCost(user.permissions);
  const isExpired = quotationStatusOf(quotation, businessToday()) === "EXPIRED";

  // 標準原価のない新規品が含まれると粗利を計算できない
  const hasAllCosts = lines.every((line) => line.standardCost);
  const margin =
    showCost && hasAllCosts
      ? marginOf(
          quotation.subtotal,
          sum(lines.map((line) => lineAmount(line.quantity, line.standardCost!))),
        )
      : null;

  return (
    <>
      <PageHeader
        title={quotation.number}
        description={quotation.subject}
        badge={<QuotationStatusBadge quotation={quotation} />}
        trail={[{ label: "販売管理" }, { label: "見積", href: "/quotations" }]}
        actions={<QuotationActions quotation={quotation} user={user} />}
      />
      {status === "REJECTED" && (
        <Notice tone="warning">
          差し戻されました。理由: {quotation.rejectionReason}(内容を直すと、もう一度申請できます)
        </Notice>
      )}
      {status === "LOST" && <Notice>失注しました。理由: {quotation.lostReason}</Notice>}
      {isExpired && (
        <Notice tone="warning">
          有効期限({formatDate(quotation.validUntil)})を過ぎています。受注日が期限より後になる受注は登録できません。作成中に戻すか複製し、条件と期限を見直してください。
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="見積の内容"
          items={[
            [
              "得意先",
              <RelatedLink
                key="customer"
                href={`/customers/${quotation.customerId}`}
                allowed={user.permissions.has("customers.view")}
              >
                {quotation.customer.name}
              </RelatedLink>,
            ],
            ["見積日", formatDate(quotation.issueDate)],
            ["有効期限", formatDate(quotation.validUntil)],
            ["納期", quotation.deliveryTerms],
            ["受渡場所", quotation.deliveryPlace],
            ["支払条件", quotation.paymentTerms],
            ["営業担当", quotation.salesRep?.name],
            ["備考", quotation.notes],
          ]}
        />
        <div className="space-y-5">
          <DetailCard
            title="引合と社内の情報"
            items={[
              ["引合日", quotation.inquiryDate && formatDate(quotation.inquiryDate)],
              ["引合内容", quotation.inquiryNotes],
              ["社内メモ", quotation.internalNotes],
              ...(showCost
                ? ([
                    [
                      "標準原価での粗利",
                      margin
                        ? `${formatYen(margin.profit)}(粗利率 ${margin.rate})`
                        : "標準原価のない品目があるため計算できません",
                    ],
                  ] as const)
                : []),
              ["作成者", quotation.createdBy?.name],
              ["申請者", quotation.requestedBy?.name],
              [
                "承認",
                quotation.approvedAt &&
                  `${quotation.approvedBy?.name ?? "システム"}(${formatDateTime(quotation.approvedAt)})`,
              ],
              ["提出日", quotation.submittedOn && formatDate(quotation.submittedOn)],
            ]}
          />
          {user.permissions.has("salesOrders.view") && quotation.salesOrders.length > 0 && (
            <RelatedCard
              title="この見積から登録した受注"
              emptyText=""
              rows={quotation.salesOrders.map((order) => ({
                id: order.id,
                href: `/sales-orders/${order.id}`,
                code: order.number,
                name: order.subject,
                note: SALES_ORDER_STATUS[order.status].label,
              }))}
            />
          )}
        </div>
      </div>
      <TableCard
        className="mt-5"
        title={`明細(${lines.length}行)`}
        rows={lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          { label: "行", align: "right", value: (line) => line.lineNumber },
          {
            label: "製品",
            value: (line) => (
              <>
                {line.itemId ? (
                  <RelatedLink href={`/products/${line.itemId}`} allowed={user.permissions.has("products.view")}>
                    {line.name}
                  </RelatedLink>
                ) : (
                  <>
                    {line.name}
                    <span className="ml-2 text-xs text-muted-foreground">新規品</span>
                  </>
                )}
                {line.notes && <p className="text-xs text-muted-foreground">{line.notes}</p>}
              </>
            ),
          },
          { label: "図番・仕様", value: (line) => line.specification || "–" },
          { label: "数量", align: "right", value: (line) => <Quantity value={line.quantity} unit={line.unit} /> },
          { label: "単価", align: "right", value: (line) => <UnitPrice line={line} /> },
          showCost && {
            label: "標準原価",
            align: "right",
            value: (line) => (line.standardCost ? formatDecimal(line.standardCost) : "–"),
          },
          { label: "消費税", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          { label: "金額", align: "right", value: (line) => formatYen(line.amount) },
        ]}
        footer={
          <DocumentTotals
            tax={summarizeTax(lines, quotation.taxRounding)}
            discount={discountTotal(lines)}
            colSpan={showCost ? 8 : 7}
          />
        }
      />
      <DocumentHistory targets={[{ entityType: "quotation", ids: [quotation.id] }]} />
    </>
  );
}
