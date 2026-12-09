import { monthLabel } from "@/lib/work-calendar";

/**
 * 一覧の URL から、出力した範囲を示す言葉を作る。
 * 期間と検索語は内容を示し、選択肢で絞り込んだ項目は、項目の名前だけを示す。
 */
const FILTER_LABELS: Record<string, string> = {
  status: "状態",
  state: "状態",
  category: "区分",
  type: "種類",
  kind: "種類",
  itemType: "品目の種類",
  source: "依頼のきっかけ",
  department: "部署",
  supplier: "仕入先",
  customer: "得意先",
  warehouse: "倉庫",
  process: "工程",
  employee: "社員",
  user: "利用者",
  module: "業務",
  entity: "対象の種類",
  action: "操作",
  role: "ロール",
  result: "結果",
  judgement: "判定",
  handling: "処置",
  method: "入金方法",
  priority: "優先度",
  urgency: "急ぎの度合い",
  rating: "評価",
  reserved: "引当",
  due: "期限",
  direction: "入出庫の向き",
};

const slash = (isoDate: string) => isoDate.replaceAll("-", "/");
const between = (from = "", to = "") => `${from && slash(from)}〜${to && slash(to)}`;

export function listConditions(params: Record<string, string>): string[] {
  const { q, from, to, dueFrom, dueTo, date, month } = params;
  const filters = Object.keys(FILTER_LABELS).filter((name) => params[name] && params[name] !== "ALL");
  return [
    (from || to) && `期間: ${between(from, to)}`,
    (dueFrom || dueTo) && `納期: ${between(dueFrom, dueTo)}`,
    date && /^\d{4}-\d{2}-\d{2}$/.test(date) && `日付: ${slash(date)}`,
    month && /^\d{4}-\d{2}$/.test(month) && `対象の月: ${monthLabel(month)}`,
    q && `検索語: ${q.slice(0, 100)}`,
    filters.length > 0 && `絞り込み: ${[...new Set(filters.map((name) => FILTER_LABELS[name]!))].join("、")}`,
  ].filter((text) => !!text) as string[];
}
