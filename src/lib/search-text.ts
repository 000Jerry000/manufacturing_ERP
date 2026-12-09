/** フリガナ検索用。ひらがなや半角カナで入力されても一致するよう、全角カタカナにそろえる */
export function toKatakana(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[ぁ-ゖ]/g, (char) => String.fromCharCode(char.charCodeAt(0) + 0x60));
}

/** コード・名称・フリガナのいずれかに一致する検索条件 */
export function codeNameKanaFilter(query: string) {
  return [
    { code: { contains: query.normalize("NFKC"), mode: "insensitive" as const } },
    { name: { contains: query, mode: "insensitive" as const } },
    { nameKana: { contains: toKatakana(query) } },
  ];
}

/** 取得後に絞り込む一覧で使う検索。全角と半角、大文字と小文字を区別しない */
export function matchesText(query: string, ...values: (string | null | undefined)[]): boolean {
  const fold = (value: string) => value.normalize("NFKC").toLowerCase();
  return !query || values.some((value) => value && fold(value).includes(fold(query)));
}
