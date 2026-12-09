import { parentPort, workerData } from "node:worker_threads";
import { TablePdf, type TablePdfProps } from "@/server/export/table-pdf";
import { renderPdf } from "@/server/pdf/render";

/** 行の多い一覧の PDF を、別のスレッドで作る(render-table-pdf.ts から起動する) */
parentPort?.postMessage(await renderPdf(TablePdf(workerData as TablePdfProps)));
