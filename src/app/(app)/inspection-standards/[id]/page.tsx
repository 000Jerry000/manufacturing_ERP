import { Ban, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/common/action-button";
import { LevelChart } from "@/components/common/charts";
import { PrimaryLink } from "@/components/common/data-list";
import { TableCard } from "@/components/common/data-table";
import { DetailCard, RelatedLink } from "@/components/common/detail-card";
import { Notice } from "@/components/common/notice";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { DocumentHistory } from "@/features/audit-logs/document-history";
import { retireStandardAction } from "@/features/inspection-standards/actions";
import { limitsText, samplingText, standardTarget } from "@/features/inspection-standards/columns";
import { getStandard, listMeasurementTrends } from "@/features/inspection-standards/queries";
import { STANDARD_STATES } from "@/features/inspection-standards/schema";
import { businessToday, formatDecimal } from "@/lib/format";
import { Decimal, sum, toDecimal } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "検査基準の詳細" };

const dayOf = (value: Date) => businessToday(value).replaceAll("-", "/");

/** 測定値の平均と範囲。数値で測らない項目では空にする */
function statisticsOf(results: { measuredValue: { toString(): string } | null }[]) {
  const values = results.flatMap((row) => (row.measuredValue ? [toDecimal(row.measuredValue)] : []));
  if (values.length === 0) return null;
  return {
    average: sum(values).div(values.length).toDecimalPlaces(4, Decimal.ROUND_HALF_UP),
    min: Decimal.min(...values),
    max: Decimal.max(...values),
  };
}

export default async function InspectionStandardPage({ params }: PageProps<"/inspection-standards/[id]">) {
  const { permissions } = await requirePermission("inspections.view");
  const standard = await findByRouteId(params, getStandard);
  const trends = await listMeasurementTrends(standard);
  const { id, version, item, revisions } = standard;
  const current = revisions.find((row) => !row.retiredAt);
  const isMaterial = item.type === "MATERIAL";
  const charts = trends.filter(
    (row) => (row.item.lowerLimit || row.item.upperLimit) && row.results.filter((line) => line.measuredValue).length > 1,
  );

  return (
    <>
      <PageHeader
        title={`${item.code} ${item.name}`}
        description={`${standardTarget(standard)}の検査基準 第${standard.revision}版`}
        badge={
          <StatusBadge tone={standard.retiredAt ? "neutral" : "success"}>
            {STANDARD_STATES[standard.retiredAt ? "RETIRED" : "CURRENT"]}
          </StatusBadge>
        }
        trail={[{ label: "品質管理" }, { label: "検査基準", href: "/inspection-standards" }]}
        actions={
          !standard.retiredAt &&
          permissions.has("inspections.edit") && (
            <>
              <ActionButton
                action={retireStandardAction}
                input={{ id, version }}
                success="検査基準の使用をやめました"
                dialog={{
                  title: "この検査基準の使用をやめますか?",
                  description: "これからの検査では、前回の検査の項目を引き継ぎます。これまでの検査の記録は変わりません。",
                  confirmLabel: "使用をやめる",
                  destructive: true,
                }}
              >
                <Ban />
                使用をやめる
              </ActionButton>
              <Button asChild>
                <Link href={`/inspection-standards/${id}/edit`}>
                  <Pencil />
                  改訂
                </Link>
              </Button>
            </>
          )
        }
      />
      {standard.retiredAt && (
        <Notice>
          {dayOf(standard.retiredAt)}に使用を終えた版です。
          {current && (
            <Link href={`/inspection-standards/${current.id}`} className="ml-1 text-primary hover:underline">
              使用中の第{current.revision}版を見る
            </Link>
          )}
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <DetailCard
          title="対象と方法"
          items={[
            [
              "品目",
              <RelatedLink
                key="item"
                href={`/${isMaterial ? "materials" : "products"}/${item.id}`}
                allowed={permissions.has(isMaterial ? "materials.view" : "products.view")}
              >
                {item.code} {item.name}
              </RelatedLink>,
            ],
            ["検査", standardTarget(standard)],
            ["検査の方法", samplingText(standard)],
            ["合格とする不良率", `${formatDecimal(standard.allowedDefectRate)}%以下`],
            ["改訂の内容", standard.notes],
            ["登録", `${dayOf(standard.createdAt)} ${standard.createdBy?.name ?? "システム"}`],
          ]}
        />
        <TableCard
          title="版の履歴"
          rows={revisions}
          rowKey={(row) => row.id}
          empty=""
          rowClassName={(row) => (row.id === id ? "bg-accent/40" : undefined)}
          columns={[
            {
              label: "版",
              value: (row) => <PrimaryLink href={`/inspection-standards/${row.id}`}>第{row.revision}版</PrimaryLink>,
            },
            { label: "登録日", value: (row) => dayOf(row.createdAt) },
            { label: "改訂の内容", className: "whitespace-normal", value: (row) => row.notes || "–" },
            { label: "使った検査", align: "right", value: (row) => `${row._count.inspections}件` },
          ]}
        />
      </div>
      <TableCard
        className="mt-5"
        title="検査項目と合格の基準"
        rows={trends}
        rowKey={(row) => row.item.id}
        empty=""
        columns={[
          { label: "順", align: "right", value: (row) => row.item.lineNumber },
          { label: "検査項目", className: "font-medium", value: (row) => row.item.name },
          { label: "測定の方法・器具", value: (row) => row.item.method || "–" },
          { label: "規格", value: (row) => limitsText(row.item) || "–" },
          { label: "合格の基準", className: "whitespace-normal", value: (row) => row.item.criteria || "–" },
          {
            label: "最近の測定値",
            align: "right",
            value: ({ item: { unit }, results }) => {
              const statistics = statisticsOf(results);
              return statistics ? (
                <>
                  平均 {formatDecimal(statistics.average)}
                  {unit}
                  <span className="block text-xs text-muted-foreground">
                    {formatDecimal(statistics.min)}〜{formatDecimal(statistics.max)}
                    {unit}
                  </span>
                </>
              ) : (
                "–"
              );
            },
          },
          {
            label: "不合格",
            align: "right",
            value: ({ results }) => `${results.filter((row) => !row.isPassed).length} / ${results.length}件`,
          },
        ]}
      />
      {charts.length > 0 && (
        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          {charts.map(({ item: target, results }) => (
            <SectionCard
              key={target.id}
              title={`${target.name}の測定値`}
              description={`最近の検査を古い順に並べています。規格 ${limitsText(target)}`}
            >
              <LevelChart
                title={`${target.name}の測定値`}
                unit={target.unit}
                series={[{ key: "value", label: "測定値" }]}
                limits={[
                  ...(target.upperLimit ? [{ value: Number(target.upperLimit), label: "上限" }] : []),
                  ...(target.lowerLimit ? [{ value: Number(target.lowerLimit), label: "下限" }] : []),
                ]}
                data={results
                  .filter((row) => row.measuredValue)
                  .map((row) => ({ label: row.inspection.number, value: Number(row.measuredValue) }))}
              />
            </SectionCard>
          ))}
        </div>
      )}
      <DocumentHistory targets={[{ entityType: "inspectionStandard", ids: revisions.map((row) => row.id) }]} showChanges />
    </>
  );
}
