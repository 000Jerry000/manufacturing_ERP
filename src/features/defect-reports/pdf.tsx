import "server-only";
import { Text } from "@react-pdf/renderer";
import {
  ACTION_STATUS,
  ACTION_TYPE_LABELS,
  DEFECT_REPORT_STATUS,
  DEFECT_SOURCE_LABELS,
  DISPOSITION_LABELS,
} from "@/features/defect-reports/schema";
import type { DefectReportDetail } from "@/features/defect-reports/queries";
import { businessToday, formatDate, formatDecimal } from "@/lib/format";
import { LinesTable } from "@/server/pdf/business-document";
import { InternalDocument, PdfSection } from "@/server/pdf/internal-document";

const Body = ({ children }: { children: string }) => <Text style={{ marginTop: 8, lineHeight: 1.5 }}>{children}</Text>;

/** 不適合の内容、原因、対策を 1 枚にまとめた報告書 */
export function DefectReportPdf({ report, companyName }: { report: DefectReportDetail; companyName: string }) {
  const partner = report.customer?.name ?? report.supplier?.name ?? "";
  return (
    <InternalDocument
      title="不適合・是正処置報告書"
      number={report.number}
      companyName={companyName}
      meta={[
        ["品名", `${report.item.code} ${report.item.name}`],
        ["発生日", formatDate(report.occurredOn)],
        ["見つけた場面", DEFECT_SOURCE_LABELS[report.source]],
        ["数量", `${formatDecimal(report.quantity)} ${report.item.unit}`],
        ["不良の分類", report.defectCategory.name],
        ["製造番号", report.productionOrder?.number ?? ""],
        ["検査番号", report.inspection?.number ?? ""],
        [report.customer ? "得意先" : "仕入先", partner],
        ["報告した人", report.reporter.name],
        ["状態", DEFECT_REPORT_STATUS[report.status].label],
      ]}
    >
      <PdfSection title="不適合の内容">
        <Body>{report.description}</Body>
      </PdfSection>
      <PdfSection title="原因">
        <Body>{report.cause || "調査中"}</Body>
      </PdfSection>
      <PdfSection title="不適合品の扱い">
        <Body>
          {report.disposition
            ? [DISPOSITION_LABELS[report.disposition], report.dispositionNotes].filter(Boolean).join(": ")
            : "検討中"}
        </Body>
      </PdfSection>
      <PdfSection title="対策">
        {report.actions.length === 0 ? (
          <Body>まだ登録していません。</Body>
        ) : (
          <LinesTable
            columns={[
              { label: "種類", flex: 1, value: (row) => ACTION_TYPE_LABELS[row.type] },
              { label: "内容", flex: 2.6, value: (row) => row.description },
              { label: "担当", flex: 1.1, value: (row) => row.assignee.name },
              { label: "期限", flex: 1.1, value: (row) => formatDate(row.dueDate) },
              {
                label: "実施した内容",
                flex: 2.4,
                value: (row) => (row.completedOn ? `${formatDate(row.completedOn)} ${row.result}` : "–"),
              },
              {
                label: "効果の確認",
                flex: 2.2,
                value: (row) =>
                  row.verifiedAt ? `${row.verifiedBy?.name ?? ""} ${row.verification}` : ACTION_STATUS[row.status].label,
              },
            ]}
            rows={report.actions}
          />
        )}
      </PdfSection>
      {report.closedAt && (
        <PdfSection title="完了">
          <Body>
            {[
              businessToday(report.closedAt).replaceAll("-", "/"),
              report.closedBy?.name ?? "",
              report.closeNotes,
            ]
              .filter(Boolean)
              .join(" ")}
          </Body>
        </PdfSection>
      )}
    </InternalDocument>
  );
}
