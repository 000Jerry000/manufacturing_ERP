import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { CompanySettingInput } from "@/features/settings/schema";
import { formatDate, formatDecimal } from "@/lib/format";
import {
  type DecimalInput,
  type SalesPrice,
  type TaxSummary,
  discountLabel,
  hasDiscount,
  taxRateLabel,
  toDecimal,
} from "@/lib/money";
import { PdfFooter } from "@/server/pdf/footer";
import { PDF_FONT } from "@/server/pdf/render";

const NAVY = "#1c3a66";
const LINE = "#b8c2cf";

const styles = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 9, lineHeight: 1.5, color: "#1b2430", padding: 36, paddingBottom: 48 },
  title: { fontSize: 18, lineHeight: 1.4, fontWeight: 700, letterSpacing: 6, textAlign: "center", color: NAVY, marginBottom: 14 },
  head: { flexDirection: "row", justifyContent: "space-between", gap: 24 },
  addressee: { width: "52%" },
  addresseeName: { fontSize: 13, lineHeight: 1.4, fontWeight: 700, borderBottomWidth: 1, borderBottomColor: NAVY, paddingBottom: 3, marginBottom: 4 },
  issuer: { width: "42%" },
  metaRow: { flexDirection: "row" },
  metaLabel: { width: 72, color: "#566274" },
  metaValue: { flex: 1 },
  total: { flexDirection: "row", alignItems: "flex-end", borderBottomWidth: 1.5, borderBottomColor: NAVY, marginTop: 12, paddingBottom: 3, width: "60%" },
  totalLabel: { fontSize: 11, lineHeight: 1.4, width: 96 },
  totalValue: { fontSize: 16, lineHeight: 1.4, fontWeight: 700 },
  boxes: { flexDirection: "row", marginTop: 10, borderLeftWidth: 0.5, borderColor: LINE },
  box: { flex: 1, borderWidth: 0.5, borderLeftWidth: 0, borderColor: LINE },
  boxLabel: { textAlign: "center", backgroundColor: "#e6ebf2", paddingVertical: 2, fontSize: 8 },
  boxValue: { textAlign: "right", paddingVertical: 4, paddingHorizontal: 4 },
  table: { marginTop: 14, borderTopWidth: 1, borderTopColor: NAVY },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE },
  headRow: { flexDirection: "row", backgroundColor: "#e6ebf2", borderBottomWidth: 0.5, borderBottomColor: LINE },
  cell: { paddingVertical: 3.5, paddingHorizontal: 4 },
  right: { textAlign: "right" },
  summary: { alignSelf: "flex-end", width: 230, marginTop: 8 },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2, borderBottomWidth: 0.5, borderBottomColor: LINE },
  notes: { marginTop: 14, borderWidth: 0.5, borderColor: LINE, padding: 8, minHeight: 48 },
  notesTitle: { fontWeight: 700, marginBottom: 2 },
  signatures: { flexDirection: "row", alignSelf: "flex-end", marginTop: 16, borderLeftWidth: 0.5, borderColor: LINE },
  signature: { width: 96, height: 72, borderWidth: 0.5, borderLeftWidth: 0, borderColor: LINE },
  signatureLabel: { textAlign: "center", backgroundColor: "#e6ebf2", paddingVertical: 2 },
  watermark: { position: "absolute", top: 360, left: 0, right: 0, textAlign: "center", fontSize: 64, color: "#c9ced6", opacity: 0.45, transform: "rotate(-24deg)" },
});

export type PdfColumn<Row> = {
  label: string;
  /** 列幅の比率 */
  flex: number;
  align?: "right";
  value: (row: Row) => string;
};

/** 発行元として印刷する項目 */
type Issuer = Pick<
  CompanySettingInput,
  "name" | "postalCode" | "address" | "phone" | "fax" | "invoiceRegistrationNumber"
>;

type BusinessDocumentProps<Row> = {
  title: string;
  number: string;
  date: Date;
  /** 宛先。会社名には「御中」、担当者がいれば「様」を付ける */
  to: { name: string; postalCode?: string; address?: string; department?: string; contactName?: string };
  company: Issuer;
  /** 登録番号を載せる書類(請求書・納品書など) */
  showRegistrationNumber?: boolean;
  staffName?: string;
  /** 「下記のとおり…」などの書き出し */
  greeting: string;
  /** 強調して表示する合計金額 */
  total?: { label: string; value: DecimalInput };
  /** 合計の下に横に並べる金額の欄(締めの請求書の、前回請求額から今回請求額までなど)。最後の欄を太字にする */
  summaryBoxes?: readonly (readonly [label: string, value: string])[];
  details: readonly (readonly [label: string, value: string])[];
  columns: PdfColumn<Row>[];
  rows: Row[];
  tax?: TaxSummary;
  /** 明細の値引額の合計。0 なら印刷しない */
  discount?: DecimalInput;
  /** 明細の下に加える行(前回請求額など) */
  extraSummary?: readonly (readonly [label: string, value: string])[];
  /** 備考の前に並べる、見出しの付いた欄(支給品、加工の指示など)。空でも枠を印刷する */
  sections?: readonly (readonly [title: string, text: string])[];
  notes?: string;
  notesTitle?: string;
  /** 未承認の伝票に重ねる文字 */
  watermark?: string;
  orientation?: "portrait" | "landscape";
  /** 先方に記入や押印をしてもらう欄(受領日、受領印など) */
  signatures?: string[];
};

export const yen = (value: DecimalInput) => {
  const amount = toDecimal(value);
  return `${amount.isNegative() ? "-" : ""}¥${formatDecimal(amount.abs())}`;
};

/** 販売の書類の、単価と値引率の列。値引のない書類では、値引率の列を作らない */
export const salesPriceColumns = <Row extends SalesPrice>(rows: Row[]): PdfColumn<Row>[] => [
  { label: "単価", flex: 1.1, align: "right", value: (line) => formatDecimal(line.unitPrice) },
  ...(hasDiscount(rows) ? [{ label: "値引", flex: 0.7, align: "right" as const, value: discountLabel }] : []),
];

/** 見積書・注文書・納品書・請求書に共通する、取引先に渡す書類 */
export function BusinessDocument<Row>(props: BusinessDocumentProps<Row>) {
  return (
    <Document title={`${props.title} ${props.number}`} author={props.company.name} language="ja">
      <BusinessPage {...props} />
    </Document>
  );
}

/** 納品書と受領書のように、複数の書類を 1 つの PDF にまとめる場合は、こちらを並べる */
export function BusinessPage<Row>(props: BusinessDocumentProps<Row>) {
  const { to, company, tax } = props;
  const discount = toDecimal(props.discount ?? 0);
  return (
    <Page size="A4" orientation={props.orientation} style={styles.page}>
      {props.watermark && (
        <Text style={styles.watermark} fixed>
          {props.watermark}
        </Text>
      )}
      <Text style={styles.title}>{props.title}</Text>
      <View style={styles.head}>
        <View style={styles.addressee}>
          {to.postalCode && <Text>〒{to.postalCode}</Text>}
          {to.address && <Text style={{ marginBottom: 4 }}>{to.address}</Text>}
          <Text style={styles.addresseeName}>
            {to.name}
            {to.contactName ? "" : " 御中"}
          </Text>
          {(to.department || to.contactName) && (
            <Text>
              {[to.department, to.contactName && `${to.contactName} 様`].filter(Boolean).join(" ")}
            </Text>
          )}
          <Text style={{ marginTop: 10 }}>{props.greeting}</Text>
        </View>
        <View style={styles.issuer}>
          <MetaRow label="番号" value={props.number} />
          <MetaRow label="日付" value={formatDate(props.date)} />
          <Text style={{ fontSize: 11, lineHeight: 1.4, fontWeight: 700, marginTop: 8 }}>{company.name}</Text>
          <Text>
            〒{company.postalCode} {company.address}
          </Text>
          <Text>
            TEL {company.phone}
            {company.fax && ` / FAX ${company.fax}`}
          </Text>
          {props.showRegistrationNumber && <Text>登録番号 {company.invoiceRegistrationNumber}</Text>}
          {props.staffName && <Text>担当 {props.staffName}</Text>}
        </View>
      </View>

      {props.total && (
        <View style={styles.total}>
          <Text style={styles.totalLabel}>{props.total.label}</Text>
          <Text style={styles.totalValue}>{yen(props.total.value)}-</Text>
          <Text style={{ marginLeft: 6 }}>(税込)</Text>
        </View>
      )}
      {props.summaryBoxes && (
        <View style={styles.boxes} wrap={false}>
          {props.summaryBoxes.map(([label, value], index) => (
            <View key={label} style={styles.box}>
              <Text style={styles.boxLabel}>{label}</Text>
              <Text
                style={
                  index === props.summaryBoxes!.length - 1 ? [styles.boxValue, { fontWeight: 700 }] : styles.boxValue
                }
              >
                {value}
              </Text>
            </View>
          ))}
        </View>
      )}
      <View style={{ marginTop: 10 }}>
        {props.details.map(([label, value]) => (
          <MetaRow key={label} label={label} value={value || "–"} />
        ))}
      </View>

      <LinesTable columns={props.columns} rows={props.rows} />

      {tax && (
        <View style={styles.summary} wrap={false}>
          {discount.gt(0) && <SummaryRow label="値引前の金額" value={yen(tax.subtotal.add(discount))} />}
          {discount.gt(0) && <SummaryRow label="値引" value={yen(discount.neg())} />}
          <SummaryRow label="小計(税抜)" value={yen(tax.subtotal)} />
          {tax.taxes.map((row) => (
            <SummaryRow
              key={row.taxRate}
              label={
                row.taxRate === 0
                  ? `消費税対象外 ${yen(row.taxableAmount)}`
                  : `消費税 ${taxRateLabel(row.taxRate)} 対象 ${yen(row.taxableAmount)}`
              }
              value={yen(row.taxAmount)}
            />
          ))}
          <SummaryRow label="合計(税込)" value={yen(tax.totalAmount)} bold />
          {props.extraSummary?.map(([label, value], index) => (
            <SummaryRow
              key={label}
              label={label}
              value={value}
              bold={index === props.extraSummary!.length - 1}
            />
          ))}
        </View>
      )}

      {props.sections?.map(([title, text]) => (
        <View key={title} style={styles.notes} wrap={false}>
          <Text style={styles.notesTitle}>{title}</Text>
          <Text>{text}</Text>
        </View>
      ))}

      {props.notes && (
        <View style={styles.notes} wrap={false}>
          <Text style={styles.notesTitle}>{props.notesTitle ?? "備考"}</Text>
          <Text>{props.notes}</Text>
        </View>
      )}

      {props.signatures && (
        <View style={styles.signatures} wrap={false}>
          {props.signatures.map((label) => (
            <View key={label} style={styles.signature}>
              <Text style={styles.signatureLabel}>{label}</Text>
            </View>
          ))}
        </View>
      )}

      <PdfFooter label={`${company.name} ${props.title} ${props.number}`} side={36} bottom={22} orientation={props.orientation} />
    </Page>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metaRow}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text style={styles.metaValue}>{value}</Text>
    </View>
  );
}

function SummaryRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={[styles.summaryRow, bold ? { fontWeight: 700 } : {}]}>
      <Text>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

/** 見出しを各ページに繰り返し、行の途中では改ページしない表 */
export function LinesTable<Row>({ columns, rows }: { columns: PdfColumn<Row>[]; rows: Row[] }) {
  return (
    <View style={styles.table}>
      <View style={styles.headRow} fixed>
        {columns.map((column) => (
          <Text
            key={column.label}
            style={[styles.cell, { flex: column.flex, fontWeight: 700 }, column.align ? styles.right : {}]}
          >
            {column.label}
          </Text>
        ))}
      </View>
      {rows.map((row, index) => (
        <View key={index} style={styles.row} wrap={false}>
          {columns.map((column) => (
            <Text
              key={column.label}
              style={[styles.cell, { flex: column.flex }, column.align ? styles.right : {}]}
            >
              {column.value(row)}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}
