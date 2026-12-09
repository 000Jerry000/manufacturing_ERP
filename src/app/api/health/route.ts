import { db } from "@/server/db";

/** 毎回データベースに問い合わせる。結果を保存して返すと、止まっていても気づけない */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * 稼働の確認(デプロイの確認と、外部の死活監視に使う)。ログインは不要。
 * 接続先や件数など、利用者のデータと設定は返さない。
 */
export const GET = async () => {
  const startedAt = performance.now();
  try {
    // 接続できること、マイグレーションが済んでいること、初期設定(npm run db:init)が済んでいることを確かめる
    const company = await db.companySetting.findUnique({ where: { id: 1 }, select: { id: true } });
    return Response.json(
      {
        status: "ok",
        database: "ok",
        initialized: company !== null,
        latencyMs: Math.round(performance.now() - startedAt),
        region: process.env.VERCEL_REGION ?? null,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    // 応答には原因を含めず、サーバーの記録にだけ残す
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    const detail = error instanceof Error ? [error.name, code, error.message].filter(Boolean).join(" ") : String(error);
    console.error("稼働の確認で、データベースに接続できませんでした:", detail);
    return Response.json({ status: "error", database: "unavailable" }, { status: 503, headers: NO_STORE });
  }
};
