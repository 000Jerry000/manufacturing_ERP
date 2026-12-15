import { sendDueAlerts } from "@/features/notifications/alerts";
import { addCalendarDays, timeOn } from "@/lib/work-calendar";
import { fromIsoDate, startOfBusinessDay } from "@/lib/format";
import { SYSTEM_CONTEXT } from "@/server/context";
import { db } from "@/server/db";
import { maintainRates } from "./cost-rates";
import { Accounting } from "./finance";
import { JobShop, SIMPLE_FLOW, saveFlow } from "./job-shop";
import { Factory } from "./manufacturing";
import { Purchasing } from "./purchasing";
import { Quality } from "./quality";
import { SalesDesk } from "./sales";
import { Staff } from "./staff";
import { takeStock } from "./stocktakes";
import { Day, createWorld } from "./world";

async function hasTransactions() {
  const counts = await Promise.all([
    db.quotation.count(),
    db.salesOrder.count(),
    db.productionOrder.count(),
    db.purchaseRequest.count(),
    db.purchaseOrder.count(),
    db.stocktake.count(),
    db.attendanceRecord.count(),
  ]);
  return counts.some((count) => count > 0);
}

/**
 * 運用開始から昨日までの取引を、1 日ずつ再現する。
 * 画面と同じ業務サービスを、それぞれの担当者として呼び出すため、在庫・原価・売掛金のつじつまが必ず合う。
 */
export async function seedDemoHistory({ opening, today }: { opening: string; today: string }) {
  if (await hasTransactions()) return false;
  const world = await createWorld(opening, today);
  const staff = await Staff.create(world);
  const quality = new Quality(staff);
  const sales = new SalesDesk();
  const factory = new Factory(staff, quality);
  const jobShop = new JobShop();
  const purchasing = new Purchasing();
  const accounting = new Accounting();
  await staff.recordAttendance();

  for (const date of world.dates) {
    const day = new Day(world, date);
    // 毎朝の期限の確認(本番では Vercel Cron が呼ぶ)
    await sendDueAlerts({ ...SYSTEM_CONTEXT, now: timeOn(date, "08:30") });
    await staff.run(day);
    await maintainRates(day);
    await quality.start(day);
    await purchasing.run(day);
    await quality.inspectReceipts(day);
    await sales.run(day);
    const shifts = await factory.run(day);
    await jobShop.run(day, shifts);
    await sales.ship(day);
    await sales.accept(day);
    await accounting.run(day);
    await takeStock(day);
    await staff.closeMonth(day);
  }

  // 古い通知は、既に読んで片付けたことにする
  const recent = startOfBusinessDay(world.calendar.shift(addCalendarDays(today, -1), -4));
  await db.notification.deleteMany({ where: { createdAt: { lt: recent } } });
  await db.notification.updateMany({
    where: { createdAt: { lt: startOfBusinessDay(world.dates.at(-1)!) } },
    data: { readAt: startOfBusinessDay(world.dates.at(-1)!) },
  });
  // 片付けた古い警告のうち、まだ期限を過ぎたままの書類は、最後の日の朝の確認で、もう一度知らせる
  await sendDueAlerts({ ...SYSTEM_CONTEXT, now: timeOn(world.dates.at(-1)!, "08:30") });
  // 履歴には標準の進め方も入っているが、画面は、見積の工程をそのまま指示書にする進め方で開く
  await saveFlow(SIMPLE_FLOW);
  return true;
}

/**
 * 今日の、いままでの出勤を記録する。時刻によって変わるため、取引の履歴とは分けて、デモを始める前に行う。
 * 今日の打刻が既にあるときは、何もしない。
 */
export async function clockInToday({ opening, today, now }: { opening: string; today: string; now: Date }) {
  const punched = await db.attendanceRecord.count({ where: { workDate: fromIsoDate(today), clockInAt: { not: null } } });
  if (punched > 0) return;
  const staff = await Staff.create(await createWorld(opening, today));
  await staff.recordToday(now);
}
