import { createHash, timingSafeEqual } from "node:crypto";
import { sendDueAlerts } from "@/features/notifications/alerts";
import { env } from "@/server/env";

/** 呼ばれるたびに、その時点の期限で確かめる */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

const digest = (value: string) => createHash("sha256").update(value).digest();

/** 長さの違いも含めて、比べる時間から合言葉を推測されないようにする */
function isAuthorized(request: Request) {
  if (!env.CRON_SECRET) return false;
  const header = request.headers.get("authorization") ?? "";
  return timingSafeEqual(digest(header), digest(`Bearer ${env.CRON_SECRET}`));
}

/**
 * 期限の警告を送る。Vercel Cron が毎朝呼び出す(vercel.json)。ログインは不要で、CRON_SECRET で守る。
 * 同じ警告は 2 回送らないため、手動で呼び直しても重ならない。応答には件数だけを返す。
 */
export const GET = async (request: Request) => {
  if (!env.CRON_SECRET) {
    return Response.json({ status: "disabled" }, { status: 503, headers: NO_STORE });
  }
  if (!isAuthorized(request)) {
    return Response.json({ status: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  try {
    const result = await sendDueAlerts();
    console.info("期限の警告を送りました:", JSON.stringify(result));
    return Response.json({ status: "ok", ...result }, { headers: NO_STORE });
  } catch (error) {
    console.error("期限の警告を送れませんでした:", error instanceof Error ? error.message : String(error));
    return Response.json({ status: "error" }, { status: 500, headers: NO_STORE });
  }
};
