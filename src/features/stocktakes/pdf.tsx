import "server-only";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { locationCodeOf } from "@/features/locations/queries";
import {
  type StocktakeDetail,
  type StocktakeLineDetail,
  differenceAmount,
  differenceOf,
  inLocationOrder,
  summarizeStocktake,
} from "@/features/stocktakes/queries";
import { STOCKTAKE_STATUS } from "@/features/stocktakes/schema";
import { formatDate, formatDateTime, formatDecimal, formatYen } from "@/lib/format";
import { type Decimal, formatPercent } from "@/lib/money";
import { LinesTable, type PdfColumn } from "@/server/pdf/business-document";
import { InternalDocument, PdfSection } from "@/server/pdf/internal-document";

type StocktakePdfProps = { stocktake: StocktakeDetail; companyName: string };

const lotLabel = (line: StocktakeLineDetail) => line.lot?.number ?? (line.item.type === "PRODUCT" ? "新しいロット" : "");
const signed = (value: Decimal | null) => (value ? `${value.gt(0) ? "+" : ""}${formatDecimal(value)}` : "–");

const itemColumns = (warehouseId: string): PdfColumn<StocktakeLineDetail>[] => [
  { label: "棚番", flex: 0.8, value: (line) => locationCodeOf(line.item, warehouseId) },
  { label: "品目コード", flex: 1.25, value: (line) => line.item.code },
  { label: "品名", flex: 2.6, value: (line) => line.item.name },
  { label: "ロット", flex: 1.1, value: lotLabel },
];

/** 数えながら書き込む表。置き場の順に並べ、実棚数を空欄にする */
export function CountSheetPdf({ stocktake, companyName }: StocktakePdfProps) {
  return (
    <InternalDocument
      title="棚卸表"
      number={stocktake.number}
      companyName={companyName}
      meta={[
        ["倉庫", stocktake.warehouse.name],
        ["棚卸日", formatDate(stocktake.countDate)],
        ["数える行", `${stocktake.lines.length}件`],
        ["数えた人", "　"],
        ["備考", stocktake.notes],
        ["数えた日時", "　"],
      ]}
    >
      <PdfSection title="品目(棚番の順)">
        <LinesTable
          rows={inLocationOrder(stocktake)}
          columns={[
            ...itemColumns(stocktake.warehouseId),
            { label: "帳簿数", flex: 0.9, align: "right", value: (line) => formatDecimal(line.bookQuantity) },
            { label: "単位", flex: 0.5, value: (line) => line.item.unit },
            { label: "実棚数", flex: 1.1, align: "right", value: () => "" },
            { label: "気づいたこと", flex: 1.8, value: () => "" },
          ]}
        />
      </PdfSection>
    </InternalDocument>
  );
}

/** 数えた結果の報告書。差異のある品目を先に示し、すべての品目を続ける */
export function StocktakeReportPdf({ stocktake, companyName, showCost }: StocktakePdfProps & { showCost: boolean }) {
  const summary = summarizeStocktake(stocktake.lines);
  const countedBy = [...new Set(stocktake.lines.flatMap((line) => line.countedBy?.name ?? []))];
  const lines = inLocationOrder(stocktake);
  const different = lines.filter((line) => !(differenceOf(line)?.isZero() ?? true));
  const resultColumns: PdfColumn<StocktakeLineDetail>[] = [
    ...itemColumns(stocktake.warehouseId),
    { label: "帳簿数", flex: 0.9, align: "right", value: (line) => formatDecimal(line.bookQuantity) },
    {
      label: "実棚数",
      flex: 0.9,
      align: "right",
      value: (line) => (line.countedQuantity ? formatDecimal(line.countedQuantity) : "未入力"),
    },
    { label: "差異", flex: 0.8, align: "right", value: (line) => signed(differenceOf(line)) },
    { label: "単位", flex: 0.5, value: (line) => line.item.unit },
  ];
  const amountColumn: PdfColumn<StocktakeLineDetail>[] = showCost
    ? [{ label: "差異の金額", flex: 1.3, align: "right", value: (line) => signed(differenceAmount(line)) }]
    : [];
  return (
    <InternalDocument
      title="棚卸報告書"
      number={stocktake.number}
      companyName={companyName}
      meta={[
        ["倉庫", stocktake.warehouse.name],
        ["棚卸日", formatDate(stocktake.countDate)],
        ["状態", STOCKTAKE_STATUS[stocktake.status].label],
        ["数えた人", countedBy.join("、")],
        ["申請した人", stocktake.requestedBy?.name ?? ""],
        [
          "承認",
          stocktake.approvedAt
            ? `${stocktake.approvedBy?.name ?? "システム"} ${formatDateTime(stocktake.approvedAt)}`
            : "",
        ],
        ["数えた行", `${summary.counted}件 / ${summary.total}件`],
        ["差異のある行", `${summary.different}件(一致率 ${formatPercent(summary.accuracy)})`],
        ...(showCost
          ? ([
              ["帳簿の金額", formatYen(summary.book)],
              ["実棚の金額", formatYen(summary.actual)],
              ["差異の金額", `${signed(summary.difference)}円`],
              ["内訳", `増 ${signed(summary.surplus)}円 / 減 ${signed(summary.loss)}円`],
            ] as const)
          : []),
        ["備考", stocktake.notes],
        ["品目の種類", [...new Set(lines.map((line) => ITEM_TYPE_LABELS[line.item.type]))].join("、")],
      ]}
    >
      <PdfSection title={`差異のある品目(${different.length}件)`}>
        <LinesTable
          rows={different}
          columns={[...resultColumns, ...amountColumn, { label: "理由", flex: 1.8, value: (line) => line.reason }]}
        />
      </PdfSection>
      <PdfSection title={`すべての品目(${lines.length}件、棚番の順)`}>
        <LinesTable rows={lines} columns={[...resultColumns, ...amountColumn]} />
      </PdfSection>
    </InternalDocument>
  );
}
