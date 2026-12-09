import "server-only";
import { Worker } from "node:worker_threads";
import { TablePdf, type TablePdfProps } from "@/server/export/table-pdf";
import { renderPdf } from "@/server/pdf/render";

/**
 * 組版は 1 行に数ミリ秒かかり、その間、サーバーはほかの利用者の画面を返せない。
 * この行数を超える一覧は、別のスレッドで作る。少ないときは、スレッドを始める時間のほうが長くなる。
 */
const WORKER_FROM = 100;
/** 同時に作る数。多いほどメモリを使う */
const MAX_WORKERS = 2;
const TIMEOUT = 60_000;

let running = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(run: () => Promise<T>): Promise<T> {
  // 空いた枠は、待っている人に直接渡す
  if (running < MAX_WORKERS) running += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

function renderInWorker(props: TablePdfProps): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./table-pdf-worker.ts", import.meta.url), { workerData: props });
    const timer = setTimeout(() => {
      reject(new Error("PDF の作成に時間がかかりすぎたため、中止しました"));
      void worker.terminate();
    }, TIMEOUT);
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => {
      clearTimeout(timer);
      // 結果を受け取ったあとなら、何も起きない
      reject(new Error(`PDF を作るスレッドが終了しました(${code})`));
    });
  });
}

/** 一覧と帳票の PDF を作る */
export async function renderTablePdf(props: TablePdfProps): Promise<Uint8Array<ArrayBuffer>> {
  const rows = props.document.tables.reduce((total, table) => total + table.rows.length, 0);
  // テストでは、TypeScript のままのファイルをスレッドで実行できない
  if (rows <= WORKER_FROM || process.env.VITEST) return renderPdf(TablePdf(props));
  return withSlot(() => renderInWorker(props));
}
