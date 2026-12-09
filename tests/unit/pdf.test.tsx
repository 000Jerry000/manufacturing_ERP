import { inflateSync } from "node:zlib";
import { Document, Page, renderToBuffer } from "@react-pdf/renderer";
import { expect, it } from "vitest";
import { PdfFooter } from "@/server/pdf/footer";
import { splitForLineBreak } from "@/server/pdf/line-break";

it("PDF の改行位置: 寸法や図番を途中で分けず、ハイフンも付けない", () => {
  const parts = splitForLineBreak("軸φ40×310、AT-1002。");
  expect(parts.map((part) => part.string)).toEqual(["軸", "φ40×310", "、", "AT-1002", "。"]);
  expect(parts.every((part) => part.hyphen === null)).toBe(true);
  expect(splitForLineBreak("検収。次").map((part) => part.string)).toEqual(["検", "収。", "次"]);
});

/** PDF の中の、圧縮した描画の命令 */
function drawingOf(pdf: Buffer): string {
  const streams = pdf.toString("latin1").matchAll(/FlateDecode[^>]*>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g);
  return [...streams].map(([, data]) => inflateSync(Buffer.from(data!, "latin1")).toString("latin1")).join("\n");
}

it.each([
  ["portrait", 841.89],
  ["landscape", 595.28],
] as const)("PDF のすべてのページの下に、文書の名前とページ番号を印刷する(%s)", async (orientation, height) => {
  const side = 31;
  const footer = <PdfFooter label="Sample" side={side} bottom={20} orientation={orientation} />;
  // 実際の文書と同じく、Page に lineHeight を指定する
  const page = { size: "A4", orientation, style: { fontSize: 9, lineHeight: 1.5 } } as const;
  const drawing = drawingOf(
    await renderToBuffer(
      <Document>
        <Page {...page}>{footer}</Page>
        <Page {...page}>{footer}</Page>
      </Document>,
    ),
  );
  expect(drawing.match(/\bT[jJ]\b/g), "1 ページに、名前とページ番号の 2 つ").toHaveLength(4);
  // 左の余白を使うのはフッターだけなので、その上端の位置が分かる。ページの外に出ていないことを確かめる
  const tops = [...drawing.matchAll(new RegExp(`^1 0 0 1 ${side} (\\S+) cm$`, "gm"))].map(([, top]) => Number(top));
  expect(tops).toHaveLength(2);
  for (const top of tops) {
    expect(top).toBeGreaterThan(height - 40);
    expect(top).toBeLessThan(height - 20);
  }
});
