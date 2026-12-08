import {
  type PurchaseRequestDetail,
  type PurchaseRequestLineRow,
  type WaitingLine,
  activeOrderLine,
  requestProgress,
} from "@/features/purchase-requests/queries";
import { PURCHASE_REQUEST_PROGRESS, PURCHASE_REQUEST_SOURCE_LABELS } from "@/features/purchase-requests/schema";
import type { Column } from "@/lib/audit";
import { formatDate } from "@/lib/format";

const PRICE_COLUMNS: readonly Column<PurchaseRequestLineRow>[] = [
  ["見込みの単価", ({ line }) => line.unitPrice.toString(), "number"],
  ["見込みの金額", ({ line }) => line.amount.toString(), "number"],
];

export const purchaseRequestColumns = (showPrice: boolean): readonly Column<PurchaseRequestLineRow>[] => [
  ["依頼番号", ({ request }) => request.number],
  ["依頼日", ({ request }) => formatDate(request.requestDate)],
  ["依頼部署", ({ request }) => request.department?.name ?? ""],
  ["依頼者", ({ request }) => request.createdBy?.name ?? ""],
  ["使い道・理由", ({ request }) => request.purpose],
  ["行", ({ line }) => String(line.lineNumber), "number"],
  ["材料コード", ({ line }) => line.item?.code ?? ""],
  ["品名", ({ line }) => line.name],
  ["材質・仕様", ({ line }) => line.specification],
  ["数量", ({ line }) => line.quantity.toString(), "number"],
  ["単位", ({ line }) => line.unit],
  ...(showPrice ? PRICE_COLUMNS : []),
  ["希望納期", ({ line }) => formatDate(line.desiredDate)],
  ["希望の仕入先", ({ line }) => line.supplier?.name ?? ""],
  ["発注番号", ({ line }) => activeOrderLine(line)?.purchaseOrder.number ?? ""],
  ["作成の方法", ({ request }) => PURCHASE_REQUEST_SOURCE_LABELS[request.source]],
  ["状態", ({ request }) => PURCHASE_REQUEST_PROGRESS[requestProgress(request)].label],
];

const WAITING_PRICE: readonly Column<WaitingLine>[] = [
  ["見込みの単価", (line) => line.unitPrice.toString(), "number"],
  ["見込みの金額", (line) => line.amount.toString(), "number"],
];

export const waitingLineColumns = (showPrice: boolean): readonly Column<WaitingLine>[] => [
  ["依頼番号", (line) => line.purchaseRequest.number],
  ["依頼部署", (line) => line.purchaseRequest.department?.name ?? ""],
  ["使い道・理由", (line) => line.purchaseRequest.purpose],
  ["材料コード", (line) => line.item?.code ?? ""],
  ["品名", (line) => line.name],
  ["材質・仕様", (line) => line.specification],
  ["数量", (line) => line.quantity.toString(), "number"],
  ["単位", (line) => line.unit],
  ...(showPrice ? WAITING_PRICE : []),
  ["希望納期", (line) => formatDate(line.desiredDate)],
  ["希望の仕入先", (line) => line.supplier?.name ?? ""],
];

export const PURCHASE_REQUEST_AUDIT_COLUMNS: readonly Column<PurchaseRequestDetail>[] = [
  ["依頼日", (row) => formatDate(row.requestDate)],
  ["依頼部署", (row) => row.department?.name ?? ""],
  ["使い道・理由", (row) => row.purpose],
  ["備考", (row) => row.notes],
];
