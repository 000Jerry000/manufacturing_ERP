/**
 * デモ環境の仕上げ。npm run demo:reset が、原本を写したあとに実行する。
 * 今日の出勤を記録し、発表で見せる状態の伝票がそろっていることを確かめる。
 */
import { businessToday } from "@/lib/format";
import { db } from "@/server/db";
import { clockInToday } from "./seed/demo";
import { listHighlights } from "./seed/demo/highlights";
import { openingDate } from "./seed/helpers";

async function main() {
  const now = new Date();
  await clockInToday({ opening: openingDate(), today: businessToday(now), now });

  const highlights = await listHighlights();
  console.log("\n発表で見せられる伝票");
  for (const [label, rows] of Map.groupBy(highlights, (row) => row.label)) {
    const found = rows.map(({ document, count, example }) => `${document} ${count}件${example ? `(${example} など)` : ""}`);
    console.log(`  ${label}: ${found.join("、")}`);
  }
  const missing = highlights.filter((row) => row.count === 0);
  if (missing.length > 0) {
    throw new Error(`デモに必要な伝票がありません: ${missing.map((row) => `${row.label}の${row.document}`).join("、")}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
