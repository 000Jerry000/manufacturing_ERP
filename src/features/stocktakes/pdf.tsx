import "server-only";
import { ITEM_TYPE_LABELS } from "@/features/items/schema";
import { type StocktakeDetail, differenceOf, progressOf } from "@/features/stocktakes/queries";
import { STOCKTAKE_STATUS } from "@/features/stocktakes/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import { LinesTable, type PdfColumn } from "@/server/pdf/business-document";
import { InternalDocument, PdfSection } from "@/server/pdf/internal-document";

type Line = StocktakeDetail["lines"][number];

/** 棚卸表。実施中は、現場で書き込めるように実棚数を空欄にする */
export function StocktakePdf({ stocktake, companyName }: { stocktake: StocktakeDetail; companyName: string }) {
  const isBlank = stocktake.status === "COUNTING";
  const countedBy = [...new Set(stocktake.lines.flatMap((line) => line.countedBy?.name ?? []))];
  const progress = progressOf(stocktake.lines);
  const columns: PdfColumn<Line>[] = [
    { label: "種類", flex: 0.6, value: (line) => ITEM_TYPE_LABELS[line.item.type] },
    { label: "品目コード", flex: 1, value: (line) => line.item.code },
    { label: "品名", flex: 2.8, value: (line) => line.item.name },
    { label: "単位", flex: 0.5, value: (line) => line.item.unit },
    { label: "帳簿数", flex: 0.9, align: "right", value: (line) => formatDecimal(line.bookQuantity) },
    {
      label: "実棚数",
      flex: 1,
      align: "right",
      value: (line) => (isBlank || line.countedQuantity === null ? "" : formatDecimal(line.countedQuantity)),
    },
    {
      label: "差異",
      flex: 0.8,
      align: "right",
      value: (line) => (isBlank ? "" : formatDecimal(differenceOf(line) ?? "0")),
    },
    { label: "理由", flex: 1.8, value: (line) => (isBlank ? "" : line.reason) },
  ];
  return (
    <InternalDocument
      title="棚卸表"
      number={stocktake.number}
      companyName={companyName}
      meta={[
        ["倉庫", stocktake.warehouse.name],
        ["棚卸日", formatDate(stocktake.countDate)],
        ["品目の数", `${progress.total}件`],
        ["状態", STOCKTAKE_STATUS[stocktake.status].label],
        ["数えた人", isBlank ? "　" : countedBy.join("、")],
        ["承認した人", stocktake.approvedBy?.name ?? ""],
        ["備考", stocktake.notes],
        ["差異のある品目", isBlank ? "" : `${progress.different}件`],
      ]}
    >
      <PdfSection title="品目">
        <LinesTable columns={columns} rows={stocktake.lines} />
      </PdfSection>
    </InternalDocument>
  );
}
