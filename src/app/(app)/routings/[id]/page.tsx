import { Calculator, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { TableCard } from "@/components/common/data-table";
import { ExportButtons } from "@/components/common/export-buttons";
import { FilterField } from "@/components/common/list-controls";
import { PageHeader } from "@/components/common/page-header";
import { SectionCard } from "@/components/common/section-card";
import { StatTiles } from "@/components/common/stat-tiles";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { canViewProductCost } from "@/features/items/access";
import { getProduct } from "@/features/products/queries";
import { calculateRouting } from "@/features/routings/queries";
import { routingCalculationSchema } from "@/features/routings/schema";
import { formatCount, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { sum } from "@/lib/money";
import { findByRouteId } from "@/lib/route-params";
import { cn } from "@/lib/utils";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "工程順序の詳細" };

const slash = (isoDate: string) => isoDate.replaceAll("-", "/");

export default async function RoutingDetailPage({ params, searchParams }: PageProps<"/routings/[id]">) {
  const { permissions } = await requirePermission("products.view");
  const { item, drawingNumber } = await findByRouteId(params, getProduct);
  const condition = routingCalculationSchema.parse(await searchParams);
  const { versions, startDate, routing, rows } = await calculateRouting(item.id, condition);
  const showCost = canViewProductCost(permissions);
  const amount = `${formatDecimal(condition.quantity)}${item.unit}`;
  const internal = rows.filter((row) => !row.process.isOutsourced);
  const longest = internal.toSorted((a, b) => b.plannedMinutes.comparedTo(a.plannedMinutes))[0];

  return (
    <>
      <PageHeader
        title={item.name}
        description={`${item.code}${drawingNumber && ` / 図番 ${drawingNumber}`} の工程順序`}
        trail={[{ label: "マスタ管理" }, { label: "工程順序", href: "/routings" }]}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={`/products/${item.id}`}>製品の詳細</Link>
            </Button>
            {permissions.has("products.edit") && (
              <Button asChild>
                <Link href={`/products/${item.id}/routing`}>
                  <Pencil />
                  {versions.length > 0 ? "新しい版を登録" : "工程を登録"}
                </Link>
              </Button>
            )}
          </>
        }
      />
      <div className="space-y-5">
        <TableCard
          title="版"
          rows={versions}
          rowKey={(row) => row.id}
          empty="工程が登録されていません。生産計画を作るには、工程の登録が必要です。"
          rowClassName={(row) => (row.id === routing?.id ? "bg-accent/60 hover:bg-accent/60" : undefined)}
          columns={[
            {
              label: "版",
              value: (row) => (
                <Link
                  href={`/routings/${item.id}?version=${row.revision}`}
                  aria-current={row.id === routing?.id || undefined}
                  className={cn("text-primary hover:underline", row.id === routing?.id && "font-bold")}
                >
                  第{row.revision}版
                </Link>
              ),
            },
            {
              label: "状態",
              value: (row) => (
                <StatusBadge tone={row.isCurrent ? "success" : "neutral"}>{row.isCurrent ? "使用中" : "以前の版"}</StatusBadge>
              ),
            },
            { label: "工程", align: "right", value: (row) => `${row._count.steps}工程` },
            { label: "使った製造", align: "right", value: (row) => `${row._count.productionOrders}件` },
            { label: "変更の理由", className: "max-w-72 truncate", value: (row) => row.notes || "–" },
            {
              label: "登録",
              value: (row) => `${row.createdBy?.name ?? "システム"}(${formatDateTime(row.createdAt)})`,
            },
          ]}
        />
        {routing && (
          <>
            <SectionCard
              title="所要時間と日程の計算"
              description="工程の1日の能力から日数を求め、稼働日に割り付けます。ほかの製造の負荷は含みません。"
            >
              <Form
                action={`/routings/${item.id}`}
                className="flex flex-wrap items-end gap-3"
                key={JSON.stringify(condition)}
              >
                <FilterField id="quantity" label={`製造数(${item.unit})`}>
                  <Input
                    id="quantity"
                    name="quantity"
                    inputMode="decimal"
                    defaultValue={condition.quantity}
                    className="w-32 text-right tabular-nums"
                  />
                </FilterField>
                <FilterField id="date" label="製造を始める日">
                  <Input id="date" name="date" type="date" defaultValue={startDate} className="w-40" />
                </FilterField>
                <input type="hidden" name="version" value={routing.revision} />
                <Button type="submit">
                  <Calculator />
                  計算する
                </Button>
              </Form>
            </SectionCard>
            {rows.length > 0 && (
              <StatTiles
                stats={[
                  { label: `${amount}の作業時間`, value: `${formatDecimal(sum(internal.map((row) => row.plannedMinutes)))}分` },
                  {
                    label: "所要日数",
                    value: `${formatCount(rows.reduce((total, row) => total + row.plannedDays, 0))}日`,
                    note: `${slash(rows[0]!.plannedStart)} 〜 ${slash(rows.at(-1)!.plannedEnd)}`,
                  },
                  longest && {
                    label: "最も時間のかかる工程",
                    value: longest.process.name,
                    note: `${formatDecimal(longest.plannedMinutes)}分 / ${longest.plannedDays}日`,
                  },
                  showCost && { label: "加工費(標準)", value: formatYen(sum(rows.map((row) => row.cost))) },
                ]}
              />
            )}
            <TableCard
              title={`工程(第${routing.revision}版、${amount})`}
              aside={
                <span className="flex flex-wrap gap-2">
                  <ExportButtons path={`/routings/${item.id}/export`} params={condition} />
                </span>
              }
              rows={rows}
              rowKey={(row) => row.id}
              empty="この版には工程がありません。"
              columns={[
                { label: "順", align: "right", value: (row) => row.sequence },
                {
                  label: "工程",
                  value: (row) => (
                    <>
                      {row.process.name}
                      {row.process.isOutsourced && (
                        <span className="ml-2">
                          <StatusBadge tone="info">外注</StatusBadge>
                        </span>
                      )}
                      {row.notes && <span className="block text-xs text-muted-foreground">{row.notes}</span>}
                    </>
                  ),
                },
                {
                  label: "段取り",
                  align: "right",
                  value: (row) => (row.process.isOutsourced ? "–" : `${formatDecimal(row.setupMinutes)}分`),
                },
                {
                  label: `加工(1${item.unit}あたり)`,
                  align: "right",
                  value: (row) => (row.process.isOutsourced ? "–" : `${formatDecimal(row.runMinutes)}分`),
                },
                {
                  label: "予定時間",
                  align: "right",
                  value: (row) => (row.process.isOutsourced ? "–" : `${formatDecimal(row.plannedMinutes)}分`),
                },
                { label: "日数", align: "right", value: (row) => `${row.plannedDays}日` },
                { label: "開始", value: (row) => slash(row.plannedStart) },
                { label: "終了", value: (row) => slash(row.plannedEnd) },
                showCost && { label: "加工費", align: "right", value: (row) => formatYen(row.cost) },
              ]}
            />
          </>
        )}
      </div>
    </>
  );
}
