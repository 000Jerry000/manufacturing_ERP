import "server-only";
import { Text } from "@react-pdf/renderer";
import type { ProductionOrderDetail } from "@/features/production/queries";
import { PRIORITY_LABELS, workOrderNumber } from "@/features/production/schema";
import { productSpecification } from "@/features/lookup/options";
import { formatDate, formatDecimal } from "@/lib/format";
import { LinesTable } from "@/server/pdf/business-document";
import { EntryTable, InternalDocument, PdfSection } from "@/server/pdf/internal-document";

const monthDay = (date: Date) => formatDate(date).slice(5);

export function ProductionOrderPdf({ order, companyName }: { order: ProductionOrderDetail; companyName: string }) {
  const { item, salesOrderLine, linksInventory } = order;
  return (
    <InternalDocument
      title={order.status === "PLANNED" ? "指示書(未発行)" : "指示書"}
      number={order.number}
      companyName={companyName}
      meta={[
        ["製品コード", item.code],
        ["図番", item.product ? productSpecification(item.product) : ""],
        ["製品名", item.name],
        ["数量", `${formatDecimal(order.quantity)} ${item.unit}`],
        ["受注番号", salesOrderLine ? salesOrderLine.salesOrder.number : "在庫用"],
        ["得意先", salesOrderLine?.salesOrder.customer.name ?? ""],
        ["製造期間", `${formatDate(order.plannedStart)} 〜 ${formatDate(order.plannedEnd)}`],
        ["完成が必要な日", formatDate(order.dueDate)],
        ["担当部署", order.department?.name ?? ""],
        ["責任者", order.manager?.name ?? ""],
        ["優先度", PRIORITY_LABELS[order.priority]],
        ["発行者", order.releasedBy?.name ?? ""],
      ]}
    >
      {order.materials.length > 0 && (
        <PdfSection title={`使用する部材${order.bom ? `(部品構成 第${order.bom.revision}版)` : ""}`}>
          <LinesTable
            columns={[
              { label: "コード", flex: 1.2, value: (line) => line.item.code },
              { label: "部材", flex: 3.2, value: (line) => line.item.name },
              {
                label: "必要数",
                flex: 1.2,
                align: "right",
                value: (line) => `${formatDecimal(line.requiredQuantity)} ${line.item.unit}`,
              },
              ...(linksInventory ? ["出庫数", "出庫者"] : ["準備した数", "確認"]).map((label) => ({
                label,
                flex: 1.2,
                value: () => "",
              })),
            ]}
            rows={order.materials}
          />
        </PdfSection>
      )}
      <PdfSection title="工程">
        <LinesTable
          columns={[
            { label: "作業指示番号", flex: 1.9, value: (row) => workOrderNumber(order.number, row.sequence) },
            { label: "工程", flex: 1.5, value: (row) => row.process.name },
            {
              label: "担当",
              flex: 2,
              value: (row) => (row.isOutsourced ? `外注: ${row.supplier?.name ?? "未定"}` : (row.assignee?.name ?? "")),
            },
            { label: "予定", flex: 1.6, value: (row) => `${monthDay(row.plannedStart)}〜${monthDay(row.plannedEnd)}` },
            {
              label: "予定時間",
              flex: 1.1,
              align: "right",
              value: (row) => (row.isOutsourced ? "–" : `${formatDecimal(row.plannedMinutes)}分`),
            },
            { label: "注意点", flex: 2.6, value: (row) => row.notes },
          ]}
          rows={order.operations}
        />
      </PdfSection>
      {/* 現場で書き込み、あとから「工数の入力」で登録する。日をまたぐ作業や、交代した作業は、空いた行に書く */}
      <PdfSection title="工数の記入">
        <EntryTable
          labels={["工程", "作業日", "作業者", "段取り(分)", "加工(分)", "検査(分)", "良品", "不良"]}
          rows={[...order.operations.filter((row) => !row.isOutsourced).map((row) => row.process.name), "", "", ""]}
        />
      </PdfSection>
      {order.notes && (
        <PdfSection title="備考">
          <Text style={{ marginTop: 12 }}>{order.notes}</Text>
        </PdfSection>
      )}
    </InternalDocument>
  );
}
