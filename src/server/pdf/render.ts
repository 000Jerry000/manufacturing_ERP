import "server-only";
import path from "node:path";
import { Font, renderToBuffer } from "@react-pdf/renderer";
import { fileResponse } from "@/server/export/file-response";
import { splitForLineBreak } from "@/server/pdf/line-break";

export const PDF_FONT = "NotoSansJP";

const fontPath = (file: string) => path.join(process.cwd(), "assets/fonts", file);

Font.register({
  family: PDF_FONT,
  fonts: [
    { src: fontPath("NotoSansJP-Regular.ttf"), fontWeight: 400 },
    { src: fontPath("NotoSansJP-Bold.ttf"), fontWeight: 700 },
  ],
});

Font.registerHyphenationCallback(splitForLineBreak);

/** PDF を作成し、ブラウザーで開ける形で返す */
export async function pdfResponse(
  fileName: string,
  document: Parameters<typeof renderToBuffer>[0],
): Promise<Response> {
  const buffer = await renderToBuffer(document);
  return fileResponse(`${fileName}.pdf`, "application/pdf", new Uint8Array(buffer), "inline");
}
