import { z } from "zod";
import { INSPECTION_TYPE_LABELS } from "@/features/inspections/schema";
import type { InspectionType, SamplingMethod } from "@/generated/prisma/enums";
import {
  decimal,
  enumOf,
  evenIfUnreadable,
  optionalDecimal,
  optionalText,
  requiredId,
  requiredText,
  selectableId,
  versionedInput,
} from "@/lib/fields";
import { listParams } from "@/lib/list-params";
import { toDecimal } from "@/lib/money";

export const SAMPLING_LABELS: Record<SamplingMethod, string> = { ALL: "全数検査", SAMPLE: "抜取検査" };

const dimension = (label: string) => optionalDecimal({ label, integerDigits: 8, scale: 4 });

const standardItem = z
  .object({
    name: requiredText("検査項目", 50),
    method: optionalText(50),
    lowerLimit: dimension("下限"),
    upperLimit: dimension("上限"),
    unit: optionalText(10),
    criteria: optionalText(100),
  })
  .superRefine(({ lowerLimit, upperLimit, unit, criteria }, context) => {
    const fail = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    const hasLimit = lowerLimit !== null || upperLimit !== null;
    if (lowerLimit !== null && upperLimit !== null && toDecimal(lowerLimit).gt(toDecimal(upperLimit))) {
      fail("upperLimit", "下限以上で入力してください");
    }
    if (hasLimit && !unit) fail("unit", "単位を入力してください");
    if (!hasLimit && !criteria) fail("criteria", "規格がない項目は、合格の基準を入力してください");
  });

export const standardSchema = z
  .object({
    itemId: requiredId("品目"),
    type: enumOf(INSPECTION_TYPE_LABELS, "検査の種類"),
    /** 工程内検査だけで使う */
    processId: selectableId,
    sampling: enumOf(SAMPLING_LABELS, "検査の方法"),
    sampleSize: optionalDecimal({ label: "抜き取る数", integerDigits: 11, scale: 3 }),
    allowedDefectRate: decimal({ label: "合格とする不良率", integerDigits: 3, scale: 2 }).refine(
      (value) => toDecimal(value).lte(100),
      "100以下で入力してください",
    ),
    notes: optionalText(500),
    items: z.array(standardItem).min(1, "検査項目を1つ以上入力してください").max(50),
  })
  .superRefine(({ type, processId, sampling, sampleSize }, context) => {
    const fail = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    if (type === "IN_PROCESS" && !processId) fail("processId", "工程を選択してください");
    if (type === "FINAL" && sampling === "SAMPLE") fail("sampling", "最終検査は、全数検査にしてください");
    if (sampling === "SAMPLE" && type !== "FINAL" && (!sampleSize || sampleSize === "0")) {
      fail("sampleSize", "抜き取る数を入力してください");
    }
  }, evenIfUnreadable)
  .superRefine(({ items }, context) => {
    items.forEach((item, index) => {
      // 過去の測定値は項目の名前で並べるため、同じ名前を使えない
      if (items.findIndex((other) => other.name === item.name) < index) {
        context.addIssue({ code: "custom", path: ["items", index, "name"], message: "同じ名前の項目があります" });
      }
    });
  })
  .transform((value) => ({
    ...value,
    processId: value.type === "IN_PROCESS" ? value.processId : null,
    sampleSize: value.sampling === "SAMPLE" ? value.sampleSize : null,
  }));

export const reviseStandardSchema = versionedInput(standardSchema);

export type StandardFormValues = z.input<typeof standardSchema>;

export const EMPTY_STANDARD_ITEM: StandardFormValues["items"][number] = {
  name: "",
  method: "",
  lowerLimit: "",
  upperLimit: "",
  unit: "",
  criteria: "",
};
export type StandardInput = z.output<typeof standardSchema>;

export const STANDARD_STATES = { CURRENT: "使用中", RETIRED: "旧版・使用停止" } as const;

const types = Object.keys(INSPECTION_TYPE_LABELS) as InspectionType[];

export const standardListSchema = z.object({
  q: listParams.text,
  type: listParams.choice(["ALL", ...types] as ["ALL", ...InspectionType[]], "ALL"),
  state: listParams.choice(["CURRENT", "RETIRED", "ALL"], "CURRENT"),
  sort: listParams.choice(["code", "createdAt"], "code"),
  dir: listParams.direction("asc"),
  page: listParams.page,
  size: listParams.size,
});

export type StandardListParams = z.output<typeof standardListSchema>;
