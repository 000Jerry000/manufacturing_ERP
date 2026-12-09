/** サーバーアクションの戻り値。画面側は ok で分岐する */
export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string>;
      /** 前回の送信が終わったかどうか分からない。同じ番号でもう一度送る */
      isUnsettled?: true;
    };
