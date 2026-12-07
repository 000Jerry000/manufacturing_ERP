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
