import type { ServiceContext } from "@/server/context";

/** 監査ログに残す接続元。前段のプロキシ(Vercel など)が設定した値の先頭を使う */
export function originFromHeaders(
  headers: Headers | null | undefined,
): Pick<ServiceContext, "ipAddress" | "userAgent"> {
  const forwarded = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return {
    // IPv4 射影アドレス(::ffff:192.0.2.1)は見慣れた IPv4 の表記にそろえる
    ipAddress: forwarded?.replace(/^::ffff:/, "") || null,
    userAgent: headers?.get("user-agent") ?? null,
  };
}
