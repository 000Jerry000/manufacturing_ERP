import { expect, it } from "vitest";
import { splitForLineBreak } from "@/server/pdf/render";

it("PDF の改行位置: 寸法や図番を途中で分けず、ハイフンも付けない", () => {
  const parts = splitForLineBreak("軸φ40×310、AT-1002。");
  expect(parts.map((part) => part.string)).toEqual(["軸", "φ40×310", "、", "AT-1002", "。"]);
  expect(parts.every((part) => part.hyphen === null)).toBe(true);
  expect(splitForLineBreak("検収。次").map((part) => part.string)).toEqual(["検", "収。", "次"]);
});
