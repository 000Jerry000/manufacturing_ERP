import { z } from "zod";

/**
 * 入力項目の共通定義。画面とサーバーの両方で使う。
 * 全角の英数字やカンマ区切りで入力されても受け付け、保存前に半角へそろえる。
 */
const toHalfWidth = (value: string) => value.normalize("NFKC").trim();

/** 前後の空白と、ほかのソフトから貼り付けたときに混ざる制御文字を除く。PostgreSQL は NUL を含む文字列を受け付けない */
export const plainText = z
  .string()
  .overwrite((value) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ""))
  .trim();

export const optionalText = (max: number) => plainText.max(max, `${max}文字以内で入力してください`);

export const requiredText = (label: string, max: number) =>
  optionalText(max).min(1, `${label}を入力してください`);

export const kanaText = (label: string, max = 100) =>
  z
    .string()
    .transform(toHalfWidth)
    .pipe(
      requiredText(label, max).regex(
        /^[ァ-ヶー・0-9A-Za-z&().\-\s]+$/,
        "カタカナで入力してください",
      ),
    );

export const optionalPhone = z
  .string()
  .transform(toHalfWidth)
  .pipe(z.string().regex(/^(0\d{1,4}-\d{1,4}-\d{3,4})?$/, "「03-1234-5678」のように入力してください"));

export const requiredPhone = optionalPhone.pipe(z.string().min(1, "電話番号を入力してください"));

export const postalCode = z
  .string()
  .transform(toHalfWidth)
  .pipe(z.string().regex(/^\d{3}-\d{4}$/, "「123-4567」の形式で入力してください"));

export const optionalEmail = z
  .string()
  .transform((value) => toHalfWidth(value).toLowerCase())
  .pipe(z.union([z.literal(""), z.email("メールアドレスの形式で入力してください").max(254)]));

/** 適格請求書発行事業者の登録番号 */
export const registrationNumberPattern = /^T\d{13}$/;
export const REGISTRATION_NUMBER_MESSAGE = "「T」と13桁の数字で入力してください";
export const REGISTRATION_CHECK_MESSAGE = "登録番号の数字に誤りがあります。通知書のとおりに入力してください";

/**
 * 登録番号の 13 桁の 1 桁目は、残りの 12 桁から求める検査用の数字(法人番号と同じ求め方)。
 * 9 −(下の桁から数えて奇数番目は 1 倍、偶数番目は 2 倍した数の合計を 9 で割った余り)
 */
export function hasValidCheckDigit(value: string): boolean {
  if (!registrationNumberPattern.test(value)) return false;
  const digits = value.slice(2).split("").toReversed();
  const total = digits.reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 2), 0);
  return 9 - (total % 9) === Number(value[1]);
}

const registrationNumber = z
  .string()
  .regex(registrationNumberPattern, REGISTRATION_NUMBER_MESSAGE)
  .refine(hasValidCheckDigit, REGISTRATION_CHECK_MESSAGE);

/** 自社の登録番号。必須 */
export const requiredRegistrationNumber = z
  .string()
  .transform((value) => toHalfWidth(value).trim().toUpperCase())
  .pipe(registrationNumber);

/** 空欄なら null にする登録番号 */
export const optionalRegistrationNumber = z
  .string()
  .transform((value) => toHalfWidth(value).trim().toUpperCase())
  .pipe(z.union([z.literal(""), registrationNumber]))
  .transform((value) => value || null);

/** マスタのコード。空欄は自動採番を表す */
export const masterCode = (max: number) =>
  z
    .string()
    .transform((value) => toHalfWidth(value).toUpperCase())
    .pipe(
      z
        .string()
        .max(max, `${max}文字以内で入力してください`)
        .regex(/^([A-Z0-9][A-Z0-9._-]*)?$/, "英数字と「-」「.」「_」で入力してください"),
    );

export const CODE_HINT = "空欄にすると自動で採番します。登録後は変更できません";

type DecimalOptions = { label: string; integerDigits: number; scale: number };

/** 小数の誤差を避けるため、数値型に変換せず文字列のまま扱う。余分な 0 は取り除く */
function canonicalDecimal(value: string): string {
  const [integer = "0", fraction = ""] = value.split(".");
  const head = integer.replace(/^0+(?=\d)/, "");
  const tail = fraction.replace(/0+$/, "");
  return tail ? `${head}.${tail}` : head;
}

const decimalText = z.string().transform((value) => toHalfWidth(value).replaceAll(",", ""));

function decimalPattern({ integerDigits, scale }: DecimalOptions, { allowsEmpty = false } = {}) {
  const fraction = scale > 0 ? `(\\.\\d{1,${scale}})?` : "";
  return new RegExp(`^(\\d{1,${integerDigits}}${fraction})${allowsEmpty ? "?" : ""}$`);
}

/**
 * 数値、日付、時刻として読めるかどうかの検証。
 * 読めない値があるときは、項目どうしを比べる検証(superRefine など)をしない。
 * 読めない値のまま計算すると失敗し、画面に何も表示されなくなる。
 */
const readable =
  (pattern: RegExp, invalid: string, blank = invalid) =>
  ({ value, issues }: z.core.ParsePayload<string>) => {
    if (!pattern.test(value)) issues.push({ code: "custom", message: value ? invalid : blank, input: value });
  };

/**
 * 読めない値があっても行う検証に付ける。入力の誤りを、一度にすべて示すため。
 * 選んだかどうかや、日付の前後のように、どの文字列でも失敗しない検証だけに使う。
 */
export const evenIfUnreadable = {
  when: ({ issues }: z.core.ParsePayload) => issues.every((issue) => issue.code !== "invalid_type"),
};

const decimalMessage = ({ integerDigits, scale }: DecimalOptions) =>
  scale > 0
    ? `0以上の数値で入力してください(整数${integerDigits}桁、小数${scale}桁まで)`
    : `0以上の整数で入力してください(${integerDigits}桁まで)`;

/** 0 以上の数値。結果は「1200.5」のような文字列 */
export const decimal = (options: DecimalOptions) =>
  decimalText
    .pipe(
      z
        .string()
        .check(readable(decimalPattern(options), decimalMessage(options), `${options.label}を入力してください`)),
    )
    .transform(canonicalDecimal);

/** 0 より大きい数値 */
export const positiveDecimal = (options: DecimalOptions) =>
  decimal(options).pipe(z.string().regex(/[1-9]/, "0より大きい数値を入力してください"));

/** 空欄なら null にする数値 */
export const optionalDecimal = (options: DecimalOptions) =>
  decimalText
    .pipe(z.string().check(readable(decimalPattern(options, { allowsEmpty: true }), decimalMessage(options))))
    .transform((value) => (value ? canonicalDecimal(value) : null));

/** 0 以上の整数(日数など)。画面では文字列、保存時は数値 */
export const integer = (label: string, max: number) =>
  z
    .string()
    .transform(toHalfWidth)
    .pipe(z.string().check(readable(/^\d{1,6}$/, "0以上の整数で入力してください", `${label}を入力してください`)))
    .transform(Number)
    .pipe(z.number().max(max, `${max}以下で入力してください`));

/**
 * 1900 年から 2099 年までの日付。年の打ち間違い(0026 年、9999 年など)を、どの画面でも受け付けない。
 * 9999 年の翌日のような 5 桁の年は文字列の大小で比べられず、期間の日付を並べる処理が終わらなくなる。
 */
const DATE_PATTERN = new RegExp(`^(?=19|20)${z.regexes.date.source.replace(/^\^/, "")}`);
const DATE_MESSAGE = "1900年から2099年までの日付を入力してください";

export const isoDate = z.string(DATE_MESSAGE).regex(DATE_PATTERN, DATE_MESSAGE);

export const requiredDate = (label: string) => {
  const message = `${label}を入力してください`;
  return z.string(message).check(readable(DATE_PATTERN, DATE_MESSAGE, message));
};

export const optionalDate = z.union([z.literal(""), isoDate], DATE_MESSAGE).transform((value) => value || null);

/** 未選択("")を null にする参照先の ID */
export const optionalId = z
  .union([z.literal(""), z.uuid()])
  .transform((value) => value || null);

/** 「未設定」を選べる選択欄の値。選択欄は空文字を値にできないため、NONE で表す */
export const NOT_SELECTED = "NONE";

export const selectableId = z
  .union([z.literal(NOT_SELECTED), z.literal(""), z.uuid()])
  .transform((value) => (value === NOT_SELECTED ? null : value || null));

/** 指定しなければシステムが決める参照先。選択欄では「自動」を NOT_SELECTED で表す */
export const automaticId = z
  .union([z.literal(NOT_SELECTED), z.uuid()])
  .transform((value) => (value === NOT_SELECTED ? undefined : value))
  .optional();

/** 「未設定」を先頭に加えた選択肢 */
export const selectableOptions = (rows: { id: string; name: string }[]) => [
  { value: NOT_SELECTED, label: "未設定" },
  ...rows.map((row) => ({ value: row.id, label: row.name })),
];

export const requiredId = (label: string) => z.uuid(`${label}を選択してください`);

export const requiredTime = (label: string) =>
  z
    .string()
    .check(readable(/^([01]\d|2[0-3]):[0-5]\d$/, "時刻の形式で入力してください", `${label}を入力してください`));

/** 画面に表示した伝票の版。表示したあとに、ほかの利用者が更新していないかを確かめる */
export const versionNumber = z.number().int().positive();

/** 更新時に、どの時点の内容を編集したかを一緒に送る */
export const versionedInput = <T extends z.ZodType>(values: T) =>
  z.object({ id: z.uuid(), version: versionNumber, values });

export const idInput = z.object({ id: z.uuid() });

/** 伝票の状態を変える操作。画面を開いたあとに更新されていないかを確認する */
export const versionedId = idInput.extend({ version: versionNumber });

export const reasonInput = versionedId.extend({
  reason: plainText.min(1, "理由を入力してください").max(500, "500文字以内で入力してください"),
});

export const setActiveInput = idInput.extend({ isActive: z.boolean() });

/** 表示名の定義({ 値: 表示名 })から、選択肢と Zod の列挙を作る */
export const optionsOf = <K extends string>(labels: Record<K, string>) =>
  (Object.entries(labels) as [K, string][]).map(([value, label]) => ({ value, label }));

/** 一覧の絞り込み用。先頭に「すべて」を加える */
export const filterOptionsOf = <K extends string>(labels: Record<K, string>) => [
  { value: "ALL", label: "すべて" },
  ...optionsOf(labels),
];

/** 部署や仕入先など、登録してあるものから 1 件を選んで絞り込む */
export const recordFilterOptions = (rows: { id: string; name: string }[]) => [
  { value: "ALL", label: "すべて" },
  ...rows.map(({ id, name }) => ({ value: id, label: name })),
];

/** 状態の定義({ 値: { label } })から、絞り込みの選択肢を作る。extra は、状態を組み合わせた条件 */
export const statusFilterOptions = (
  statuses: Record<string, { label: string }>,
  extra: Record<string, { label: string }> = {},
) => [
  { value: "ALL", label: "すべて" },
  ...Object.entries({ ...extra, ...statuses }).map(([value, { label }]) => ({ value, label })),
];

export const enumOf = <K extends string>(labels: Record<K, string>, label: string) =>
  z.enum(Object.keys(labels) as [K, ...K[]], `${label}を選択してください`);
