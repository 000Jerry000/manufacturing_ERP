/**
 * 日本語は単語の区切りに空白がないため、どの文字の間でも改行できるようにする。
 * ただし「φ40×310」のような寸法や図番は途中で分けず、句読点は行頭に置かない。
 * 「3-10」と読み違えるおそれがあるので、改行した位置にハイフンは付けない。
 */
export const splitForLineBreak = (word: string) =>
  (word.match(/[\x21-\x7EφΦ×°±]{1,18}|.[、。」』)]*/gu) ?? [word]).map((string) => ({ string, hyphen: null }));
