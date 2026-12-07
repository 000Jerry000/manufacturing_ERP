import "server-only";
import path from "node:path";
import { Font, renderToBuffer } from "@react-pdf/renderer";
import { fileResponse } from "@/server/table-export";

export const PDF_FONT = "NotoSansJP";

const fontPath = (file: string) => path.join(process.cwd(), "assets/fonts", file);

Font.register({
  family: PDF_FONT,
  fonts: [
    { src: fontPath("NotoSansJP-Regular.ttf"), fontWeight: 400 },
    { src: fontPath("NotoSansJP-Bold.ttf"), fontWeight: 700 },
  ],
});

/**
 * 日本語は単語の区切りに空白がないため、どの文字の間でも改行できるようにする。
 * ただし「φ40×310」のような寸法や図番は途中で分けず、句読点は行頭に置かない。
 * 「3-10」と読み違えるおそれがあるので、改行した位置にハイフンは付けない。
 */
export const splitForLineBreak = (word: string) =>
  (word.match(/[\x21-\x7EφΦ×°±]{1,18}|.[、。」』)]*/gu) ?? [word]).map((string) => ({ string, hyphen: null }));

Font.registerHyphenationCallback(splitForLineBreak);

/** PDF を作成し、ブラウザーで開ける形で返す */
export async function pdfResponse(
  fileName: string,
  document: Parameters<typeof renderToBuffer>[0],
): Promise<Response> {
  const buffer = await renderToBuffer(document);
  return fileResponse(`${fileName}.pdf`, "application/pdf", new Uint8Array(buffer), "inline");
}
