import { StyleSheet, Text, View } from "@react-pdf/renderer";

const FONT_SIZE = 7.5;
const HEIGHT = FONT_SIZE * 1.5;

/** A4 の高さ(pt) */
const PAGE_HEIGHT = { portrait: 841.89, landscape: 595.28 };

const styles = StyleSheet.create({
  footer: { position: "absolute", flexDirection: "row", justifyContent: "space-between", fontSize: FONT_SIZE, color: "#566274" },
});

type PdfFooterProps = {
  label: string;
  /** ページ番号の前に付ける言葉 */
  note?: string;
  /** 左右の余白と、ページの下端からの距離 */
  side: number;
  bottom: number;
  orientation?: keyof typeof PAGE_HEIGHT;
};

/**
 * すべてのページの下に、文書の名前とページ番号を印刷する。
 * Page に lineHeight を指定すると、bottom で配置した要素が印刷されないため、top で配置する。
 */
export function PdfFooter({ label, note, side, bottom, orientation = "portrait" }: PdfFooterProps) {
  return (
    <View style={[styles.footer, { left: side, right: side, top: PAGE_HEIGHT[orientation] - bottom - HEIGHT }]} fixed>
      <Text>{label}</Text>
      <Text render={({ pageNumber, totalPages }) => `${note ? `${note} ` : ""}${pageNumber} / ${totalPages}`} />
    </View>
  );
}
