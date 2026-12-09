import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { CompanySettingInput } from "@/features/settings/schema";
import type { ExportDocument, PreparedColumn } from "@/server/export/document";
import {
  CELL_PADDING,
  CONTENT,
  FONT_SIZE,
  LINE_HEIGHT,
  MARGIN,
  type Panel,
  type Segment,
  TITLE_HEIGHT,
  paginate,
} from "@/server/export/pdf-layout";
import { PdfFooter } from "@/server/pdf/footer";
import { PDF_FONT } from "@/server/pdf/render";

const NAVY = "#1c3a66";
const LINE = "#b8c2cf";
const MUTED = "#566274";

/** 1 ページ目の見出しと、主な数字の 1 段の高さ */
const HEAD_HEIGHT = 62;
const SUMMARY_HEIGHT = 61;
const SUMMARY_COLUMNS = 4;

const styles = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: FONT_SIZE,
    lineHeight: LINE_HEIGHT,
    color: "#1b2430",
    paddingHorizontal: MARGIN.side,
    paddingTop: MARGIN.top,
    paddingBottom: MARGIN.bottom,
  },
  head: { height: HEAD_HEIGHT - 10, marginBottom: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.5, borderBottomColor: NAVY, paddingBottom: 6 },
  title: { fontSize: 15, lineHeight: 1.4, fontWeight: 700, color: NAVY },
  conditions: { marginTop: 2, fontSize: 8.5, maxLines: 1, textOverflow: "ellipsis" },
  company: { textAlign: "right" },
  companyName: { fontSize: 10, lineHeight: 1.4, fontWeight: 700 },
  summary: { flexDirection: "row", flexWrap: "wrap" },
  summaryItem: { width: `${100 / SUMMARY_COLUMNS}%`, height: SUMMARY_HEIGHT - 4, marginBottom: 4, paddingVertical: 4, paddingHorizontal: 6, borderLeftWidth: 2, borderLeftColor: LINE },
  summaryLabel: { color: "#3f4b5c", maxLines: 1, textOverflow: "ellipsis" },
  summaryNote: { color: "#3f4b5c", maxLines: 2, textOverflow: "ellipsis" },
  summaryValue: { fontSize: 12, lineHeight: 1.4, fontWeight: 700 },
  tableTitle: { height: TITLE_HEIGHT, paddingTop: 13, fontSize: 10, lineHeight: 1.4, fontWeight: 700, color: NAVY },
  headRow: { flexDirection: "row", backgroundColor: "#e6ebf2", borderTopWidth: 0.5, borderTopColor: NAVY, borderBottomWidth: 0.5, borderBottomColor: LINE, fontWeight: 700 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE },
  totalRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: NAVY, backgroundColor: "#f3f5f9", fontWeight: 700 },
  cell: { paddingVertical: CELL_PADDING.vertical, paddingHorizontal: CELL_PADDING.horizontal },
  note: { paddingVertical: 6, color: MUTED },
});

const alignOf = ({ kind }: PreparedColumn) => (kind === "number" || kind === "yen" ? "right" : "left");

function Cells({ panel, columns, texts }: { panel: Panel; columns: PreparedColumn[]; texts: readonly string[] }) {
  return panel.map(({ index, width }, position) => (
    <Text key={index} style={[styles.cell, { width, textAlign: alignOf(columns[index]!) }]}>
      {texts[position]}
    </Text>
  ));
}

function TableSegment({ segment }: { segment: Segment }) {
  const { panel, title, rows, total, table } = segment;
  const { columns } = table;
  return (
    <View>
      {title && <Text style={styles.tableTitle}>{title}</Text>}
      <View style={styles.headRow}>
        <Cells panel={panel} columns={columns} texts={panel.map(({ index }) => columns[index]!.label)} />
      </View>
      {rows.map((texts, row) => (
        <View key={row} style={styles.row}>
          <Cells panel={panel} columns={columns} texts={texts} />
        </View>
      ))}
      {total && (
        <View style={styles.totalRow}>
          <Cells panel={panel} columns={columns} texts={total} />
        </View>
      )}
      {segment.isEmpty && <Text style={styles.note}>条件に当てはまるデータはありません。</Text>}
      {segment.hasNote && (
        <Text style={styles.note}>長い内容は「…」で省略しています。すべての内容は、CSVかExcelで確認できます。</Text>
      )}
    </View>
  );
}

/** 別のスレッドに渡すため、関数を含めない */
export type TablePdfProps = {
  document: ExportDocument;
  company: Pick<CompanySettingInput, "name" | "postalCode" | "address" | "phone">;
  issuedAt: string;
};

/** 一覧と帳票の PDF。A4 横で、会社の情報、条件、出力日時を付ける */
export function TablePdf({ document, company, issuedAt }: TablePdfProps) {
  const { title, conditions, summary = [], tables } = document;
  const isList = tables.length === 1 && summary.length === 0;
  const firstPageHeight = HEAD_HEIGHT + Math.ceil(summary.length / SUMMARY_COLUMNS) * SUMMARY_HEIGHT;
  const pages = paginate(tables, firstPageHeight, !isList);
  return (
    <Document title={title} author={company.name} language="ja">
      {pages.map((segments, page) => (
        <Page key={page} size="A4" orientation="landscape" style={styles.page}>
          {page === 0 && (
            <View style={styles.head}>
              <View style={{ width: CONTENT.width * 0.62 }}>
                <Text style={styles.title}>{title}</Text>
                <Text style={styles.conditions}>
                  {[...conditions, ...(isList ? [`${tables[0]!.rows.length}件`] : [])].join(" / ")}
                </Text>
              </View>
              <View style={styles.company}>
                <Text style={styles.companyName}>{company.name}</Text>
                <Text>
                  〒{company.postalCode} {company.address}
                </Text>
                <Text>TEL {company.phone}</Text>
              </View>
            </View>
          )}
          {page === 0 && summary.length > 0 && (
            <View style={styles.summary}>
              {summary.map(({ label, value, note }) => (
                <View key={label} style={styles.summaryItem}>
                  <Text style={styles.summaryLabel}>{label}</Text>
                  <Text style={styles.summaryValue}>{value}</Text>
                  {note && <Text style={styles.summaryNote}>{note}</Text>}
                </View>
              ))}
            </View>
          )}
          {segments.map((segment, index) => (
            <TableSegment key={index} segment={segment} />
          ))}
          <PdfFooter
            label={`${company.name} ${title}`}
            note={`${issuedAt} 出力`}
            side={MARGIN.side}
            bottom={18}
            orientation="landscape"
          />
        </Page>
      ))}
    </Document>
  );
}
