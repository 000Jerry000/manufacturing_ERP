import { businessToday, startOfBusinessDay } from "@/lib/format";
import { SYSTEM_CONTEXT, type ServiceContext } from "@/server/context";

/** 運用開始日。取引の履歴は、この日の在庫から始まる(6 か月前の月初) */
export function openingDate(today = businessToday()): string {
  const [year, month] = today.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 - 6, 1)).toISOString().slice(0, 10);
}

/** マスタは、運用開始日に登録したことにする */
export const SEED_CONTEXT: ServiceContext = { ...SYSTEM_CONTEXT, now: startOfBusinessDay(openingDate()) };

/** 登録済みのコードを除き、未登録のものだけを処理する */
export async function forMissing<Row extends { code: string }>(
  rows: Row[],
  existing: { code: string }[],
  create: (row: Row) => Promise<unknown>,
) {
  const codes = new Set(existing.map((row) => row.code));
  for (const row of rows) {
    if (!codes.has(row.code)) await create(row);
  }
}

export const idsByCode = (rows: { id: string; code: string }[]) => {
  const map = new Map(rows.map((row) => [row.code, row.id]));
  return (code: string) => {
    const id = map.get(code);
    if (!id) throw new Error(`初期データの参照先が見つかりません: ${code}`);
    return id;
  };
};
