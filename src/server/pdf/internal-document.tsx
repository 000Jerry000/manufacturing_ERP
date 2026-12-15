import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/format";
import { PdfFooter } from "@/server/pdf/footer";
import { PDF_FONT } from "@/server/pdf/render";

const NAVY = "#1c3a66";
const LINE = "#b8c2cf";

const styles = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 9, lineHeight: 1.5, color: "#1b2430", padding: 32, paddingBottom: 44 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1.5, borderBottomColor: NAVY, paddingBottom: 6 },
  title: { fontSize: 17, lineHeight: 1.4, fontWeight: 700, letterSpacing: 4, color: NAVY },
  number: { fontSize: 13, lineHeight: 1.4, fontWeight: 700 },
  meta: { flexDirection: "row", flexWrap: "wrap", marginTop: 10, borderTopWidth: 0.5, borderLeftWidth: 0.5, borderColor: LINE },
  metaItem: { width: "50%", flexDirection: "row", borderRightWidth: 0.5, borderBottomWidth: 0.5, borderColor: LINE },
  metaLabel: { width: 84, padding: 4, backgroundColor: "#eef1f6", color: "#3f4b5c" },
  metaValue: { flex: 1, padding: 4 },
  sectionTitle: { marginTop: 14, fontSize: 10.5, lineHeight: 1.4, fontWeight: 700, color: NAVY },
  entryRow: { flexDirection: "row", borderLeftWidth: 0.5, borderBottomWidth: 0.5, borderColor: LINE },
  entryCell: { paddingHorizontal: 5, paddingVertical: 5, borderRightWidth: 0.5, borderColor: LINE },
});

type InternalDocumentProps = {
  title: string;
  number: string;
  companyName: string;
  meta: (readonly [label: string, value: string])[];
  children: ReactNode;
};

/** 指示書など、社内で使う帳票の体裁 */
export function InternalDocument({ title, number, companyName, meta, children }: InternalDocumentProps) {
  return (
    <Document title={`${title} ${number}`} author={companyName} language="ja">
      <Page size="A4" style={styles.page}>
        <View style={styles.head}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.number}>{number}</Text>
        </View>
        <View style={styles.meta}>
          {meta.map(([label, value]) => (
            <View key={label} style={styles.metaItem}>
              <Text style={styles.metaLabel}>{label}</Text>
              <Text style={styles.metaValue}>{value || "–"}</Text>
            </View>
          ))}
        </View>
        {children}
        <PdfFooter label={`${companyName} ${title} ${number}`} note={`${formatDateTime(new Date())} 出力`} side={32} bottom={20} />
      </Page>
    </Document>
  );
}

/** 見出しと表の先頭だけがページの下に残らないように、続きの余白が足りないときは見出しから次のページへ送る */
export function PdfSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <Text style={styles.sectionTitle} minPresenceAhead={70}>
        {title}
      </Text>
      <View style={{ marginTop: -8 }}>{children}</View>
    </>
  );
}

type EntryTableProps = {
  /** 1 列目の見出しと、手で書き込む列の見出し */
  labels: readonly [first: string, ...entries: string[]];
  /** 1 列目に印刷する言葉。空の行は、行が足りないときに使う */
  rows: string[];
};

/** 現場で手で書き込むための表。書きやすいように、行を高くして縦の罫線を引く */
export function EntryTable({ labels, rows }: EntryTableProps) {
  const cells = (values: readonly string[], style: { fontWeight: 700 } | { height: number; paddingTop: number }) =>
    values.map((value, index) => (
      <Text key={index} style={[styles.entryCell, { flex: index === 0 ? 1.8 : 1 }, style]}>
        {value}
      </Text>
    ));
  return (
    <View style={{ marginTop: 16 }}>
      <View style={[styles.entryRow, { borderTopWidth: 0.5, backgroundColor: "#eef1f6" }]} fixed>
        {cells(labels, { fontWeight: 700 })}
      </View>
      {rows.map((first, index) => (
        <View key={index} style={styles.entryRow} wrap={false}>
          {cells([first, ...labels.slice(1).map(() => "")], { height: 26, paddingTop: 7 })}
        </View>
      ))}
    </View>
  );
}
