import { getStocktake } from "@/features/stocktakes/queries";
import { stocktakeCountSchema, stocktakeSchema } from "@/features/stocktakes/schema";
import * as stocktakes from "@/features/stocktakes/service";
import type { Day } from "./world";

const REASONS = {
  MATERIAL: ["出庫の記録もれ", "端材を廃棄した分", "数え間違いの修正"],
  PRODUCT: ["傷のある品物を廃棄した分", "見本として使った分", "数え間違いの修正"],
};

/** 棚卸する日(何稼働日前か)と倉庫、帳簿と差異のある品目。最後の棚卸は、承認待ちで残す */
const SCHEDULE: { day: number; type: "MATERIAL" | "PRODUCT"; different: string[] }[] = [
  { day: 63, type: "MATERIAL", different: ["M00002", "M00031", "M00036"] },
  { day: 2, type: "PRODUCT", different: ["P00006", "P00010", "P00012", "P00024"] },
];

export async function takeStock(day: Day) {
  const { random } = day.world;
  for (const { type, different, ...seed } of SCHEDULE) {
    if (day.daysAgo === seed.day) {
      const { id } = await stocktakes.createStocktake(
        day.as("warehouse"),
        stocktakeSchema.parse({ warehouseId: day.world.warehouseId(type), countDate: day.date, notes: "定期の棚卸" }),
      );
      const row = (await getStocktake(id))!;
      // 製品はロットごとに数えるため、差異は品目ごとに1ロットだけにする
      const differentLines = new Set(
        different.map((code) => row.lines.find((line) => line.item.code === code && line.bookQuantity.gte(5))?.id),
      );
      await stocktakes.saveStocktakeCounts(
        day.as("warehouse"),
        stocktakeCountSchema.parse({
          id,
          version: row.version,
          lines: row.lines.map((line) => {
            const book = line.bookQuantity.toNumber();
            const isDifferent = differentLines.has(line.id);
            return {
              id: line.id,
              countedQuantity: isDifferent ? String(Math.floor(book) - random.int(1, 2)) : line.bookQuantity.toString(),
              reason: isDifferent ? random.pick(REASONS[type]) : "",
            };
          }),
        }),
      );
      await stocktakes.requestStocktakeApproval(day.as("warehouse"), { id, version: row.version + 1 });
      if (seed.day > 5) await stocktakes.approveStocktake(day.as("management"), { id, version: row.version + 2 });
    }
  }
}
