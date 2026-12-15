import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedCard, RelatedLink } from "@/components/common/detail-card";
import { documentTotals } from "@/components/common/document-totals";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { UnitPrice } from "@/components/common/unit-price";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { canViewProductCost } from "@/features/items/access";
import { expectedCostOf } from "@/features/process-steps/calculation";
import { QuotationCalculationCards } from "@/features/quotations/calculation-card";
import { getQuotation } from "@/features/quotations/queries";
import { QuotationActions } from "@/features/quotations/quotation-actions";
import { QuotationStatusBadge } from "@/features/quotations/quotation-status";
import { quotationStatusOf } from "@/features/quotations/schema";
import { salesOrderStatusOf } from "@/features/sales-orders/schema";
import { getSystemSetting } from "@/features/settings/service";
import { businessToday, formatDate, formatDateTime, formatYen } from "@/lib/format";
import { discountTotal, marginOf, summarizeTax, sum, taxRateLabel } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "見積の詳細" };

export default async function QuotationDetailPage({ params }: PageProps<"/quotations/[id]">) {
  const user = await requirePermission("quotations.view");
  const quotation = await findByRouteId(params, getQuotation);
  const { lines, status } = quotation;
  const { requiresQuotationApproval } = await getSystemSetting();
  const showCost = canViewProductCost(user.permissions);
  const isExpired = quotationStatusOf(quotation, businessToday()) === "EXPIRED";

  // 工程ごとの計算も標準原価もない新規品が含まれると、粗利を計算できない
  const costs = new Map(lines.map((line) => [line.id, expectedCostOf(line)]));
  const known = [...costs.values()].filter((cost) => cost !== null);
  const margin = known.length === lines.length ? marginOf(quotation.subtotal, sum(known)) : null;

  return (
    <>
      <PageHeader
        title={quotation.number}
        description={quotation.subject}
        badge={<QuotationStatusBadge quotation={quotation} />}
        trail={[{ label: "見積", href: "/quotations" }]}
        actions={<QuotationActions quotation={quotation} user={user} requiresApproval={requiresQuotationApproval} />}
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
      <div className="grid items-start gap-4 xl:grid-cols-2">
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
        <div className="space-y-4">
          <DetailCard
            title="引合と社内の情報"
            items={[
              ["引合日", quotation.inquiryDate && formatDate(quotation.inquiryDate)],
              ["引合内容", quotation.inquiryNotes],
              ["社内メモ", quotation.internalNotes],
              ...(showCost
                ? ([
                    [
                      "粗利の見込み",
                      margin
                        ? `${formatYen(margin.profit)}(粗利率 ${margin.rate})`
                        : "原価の分からない明細があるため計算できません",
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
                note: salesOrderStatusOf(order).label,
              }))}
            />
          )}
        </div>
      </div>
      <TableCard
        className="mt-4"
        title={`明細(${lines.length}行)`}
        rows={lines}
        rowKey={(line) => line.id}
        empty="明細はありません。"
        columns={[
          { label: "行", align: "index", value: (line) => line.lineNumber },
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
            label: "原価の見込み",
            align: "right",
            value: (line) => {
              const cost = costs.get(line.id);
              return cost ? formatYen(cost) : "–";
            },
          },
          { label: "消費税", align: "right", value: (line) => taxRateLabel(line.taxRate) },
          { label: "金額", align: "right", value: (line) => formatYen(line.amount) },
        ]}
        totals={documentTotals(summarizeTax(lines, quotation.taxRounding), discountTotal(lines))}
      />
      <QuotationCalculationCards lines={lines} />
      <DocumentHistory targets={[{ entityType: "quotation", ids: [quotation.id] }]} />
    </>
  );
}
