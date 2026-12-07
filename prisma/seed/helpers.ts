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
