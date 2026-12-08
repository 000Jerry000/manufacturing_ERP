/** 一覧画面の検索条件・並び順・ページは、すべて URL パラメーターで持つ */
export type ListState = Record<string, string | number>;

export function listHref(pathname: string, state: ListState, changes: ListState = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...state, ...changes })) {
    if (value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${pathname}?${text}` : pathname;
}
