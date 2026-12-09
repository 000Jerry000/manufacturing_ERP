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

type PdfDocument = Parameters<typeof renderToBuffer>[0];

export const renderPdf = async (document: PdfDocument) => new Uint8Array(await renderToBuffer(document));

/** PDF を、ブラウザーで開ける形で返す */
export const pdfFileResponse = (fileName: string, content: Uint8Array<ArrayBuffer>) =>
  fileResponse(`${fileName}.pdf`, "application/pdf", content, "inline");

/** 伝票の PDF を作成して返す */
export const pdfResponse = async (fileName: string, document: PdfDocument) =>
  pdfFileResponse(fileName, await renderPdf(document));
