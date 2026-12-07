/** サーバーアクションの戻り値。画面側は ok で分岐する */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };
