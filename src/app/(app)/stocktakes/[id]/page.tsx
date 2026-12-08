import type { Metadata } from "next";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { ExportButtons } from "@/components/common/export-buttons";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { Quantity } from "@/components/common/quantity";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { SignedQuantity } from "@/features/inventory/movement-cells";
import { canViewAllStockCost } from "@/features/items/access";
import { locationCodeOf } from "@/features/locations/queries";
import { CountForm } from "@/features/stocktakes/count-form";
import {
  differenceAmount,
  differenceOf,
  getStocktake,
  inLocationOrder,
  summarizeStocktake,
} from "@/features/stocktakes/queries";
import { StocktakeActions } from "@/features/stocktakes/stocktake-actions";
import { StocktakeStatusBadge } from "@/features/stocktakes/stocktake-status";
import { formatDate, formatDateTime, formatYen } from "@/lib/format";
import { formatPercent } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "棚卸の詳細" };

export default async function StocktakeDetailPage({ params }: PageProps<"/stocktakes/[id]">) {
  const user = await requirePermission("stocktakes.view");
  const stocktake = await findByRouteId(params, getStocktake);
  const { status } = stocktake;
  const summary = summarizeStocktake(stocktake.lines);
  const lines = inLocationOrder(stocktake);
  const showCost = canViewAllStockCost(user.permissions);
  const isCounting = status === "COUNTING" && user.permissions.has("stocktakes.edit");

  return (
    <>
      <PageHeader
        title={stocktake.number}
        description={stocktake.warehouse.name}
        badge={<StocktakeStatusBadge status={status} />}
        trail={[{ label: "在庫管理" }, { label: "棚卸", href: "/stocktakes" }]}
        actions={
          <>
            <ExportButtons path="/stocktakes/export" params={{ q: stocktake.number }} />
            <StocktakeActions stocktake={stocktake} user={user} />
          </>
        }
      />
      {status === "COUNTING" && stocktake.rejectionReason && (
        <Notice tone="warning">差し戻されました。理由: {stocktake.rejectionReason}</Notice>
      )}
      {status === "CANCELLED" && <Notice>取り消しました。理由: {stocktake.cancelReason}</Notice>}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="棚卸の内容"
          items={[
            ["倉庫", stocktake.warehouse.name],
            ["棚卸日", formatDate(stocktake.countDate)],
            ["備考", stocktake.notes],
            ["登録者", `${stocktake.createdBy?.name ?? "システム"}(${formatDateTime(stocktake.createdAt)})`],
          ]}
        />
        <DetailCard
          title="結果"
          items={[
            ["入力済", `${summary.counted}件 / ${summary.total}件`],
            ["差異のある行", `${summary.different}件`],
            ["一致率", formatPercent(summary.accuracy)],
            ...(showCost
              ? ([
                  ["帳簿の金額", formatYen(summary.book)],
                  ["実棚の金額", formatYen(summary.actual)],
                  [
                    "差異の金額",
                    `${formatYen(summary.difference)}(増 ${formatYen(summary.surplus)} / 減 ${formatYen(summary.loss)})`,
                  ],
                ] as const)
              : []),
            ["申請者", stocktake.requestedBy?.name],
            [
              "承認",
              stocktake.approvedAt &&
                `${stocktake.approvedBy?.name ?? "システム"}(${formatDateTime(stocktake.approvedAt)})`,
            ],
          ]}
        />
      </div>
      {isCounting ? (
        <CountForm
          rows={lines.map((line) => ({
            id: line.id,
            code: line.item.code,
            name: line.item.name,
            unit: line.item.unit,
            book: line.bookQuantity.toString(),
            lot: line.lot?.number ?? (line.item.type === "PRODUCT" ? "新しいロット" : ""),
            location: locationCodeOf(line.item, stocktake.warehouseId),
          }))}
          values={{
            id: stocktake.id,
            version: stocktake.version,
            lines: lines.map((line) => ({
              id: line.id,
              countedQuantity: line.countedQuantity?.toString() ?? "",
              reason: line.reason,
            })),
          }}
        />
      ) : (
        <TableCard
          className="mt-5"
          title={`品目(${summary.total}件)`}
          // 差異のある品目を先に並べ、承認する人が確認しやすいようにする
          rows={lines.toSorted(
            (a, b) => Number(!!differenceOf(a)?.isZero()) - Number(!!differenceOf(b)?.isZero()),
          )}
          rowKey={(line) => line.id}
          empty="品目はありません。"
          columns={[
            { label: "棚番", value: (line) => locationCodeOf(line.item, stocktake.warehouseId) || "–" },
            {
              label: "品目",
              value: (line) => (
                <RelatedLink href={`/inventory/${line.itemId}`} allowed={user.permissions.has("inventory.view")}>
                  <span className="mr-2 tabular-nums">{line.item.code}</span>
                  {line.item.name}
                </RelatedLink>
              ),
            },
            {
              label: "ロット",
              value: (line) =>
                line.lot ? (
                  <RelatedLink href={`/inventory/lots/${line.lot.id}`} allowed={user.permissions.has("inventory.view")}>
                    {line.lot.number}
                  </RelatedLink>
                ) : (
                  "–"
                ),
            },
            {
              label: "帳簿数",
              align: "right",
              value: (line) => <Quantity value={line.bookQuantity} unit={line.item.unit} />,
            },
            {
              label: "実棚数",
              align: "right",
              value: (line) =>
                line.countedQuantity ? <Quantity value={line.countedQuantity} unit={line.item.unit} /> : "–",
            },
            {
              label: "差異",
              align: "right",
              value: (line) => {
                const difference = differenceOf(line);
                return !difference || difference.isZero() ? (
                  "–"
                ) : (
                  <span className="font-bold">
                    <SignedQuantity value={difference} unit={line.item.unit} />
                  </span>
                );
              },
            },
            showCost && {
              label: "差異の金額",
              align: "right",
              value: (line) => (differenceAmount(line).isZero() ? "–" : formatYen(differenceAmount(line))),
            },
            { label: "理由", value: (line) => line.reason || "–" },
            { label: "数えた人", value: (line) => line.countedBy?.name ?? "–" },
          ]}
        />
      )}
      <DocumentHistory targets={[{ entityType: "stocktake", ids: [stocktake.id] }]} showChanges />
    </>
  );
}
