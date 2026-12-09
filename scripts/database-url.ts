/**
 * マイグレーションとデータのコピーで使う、接続プールを通さない接続先。
 *
 * - DIRECT_URL: 自分で設定する直接の接続先
 * - DATABASE_URL_UNPOOLED: Vercel の Neon 連携が設定する直接の接続先
 * - DATABASE_URL: どちらもなければ、アプリケーションと同じ接続先(ローカルの PostgreSQL など)
 *
 * 接続プール(PgBouncer)経由では、マイグレーションの排他制御(アドバイザリーロック)が正しく働かない。
 */
export const DIRECT_URL_VARIABLES = ["DIRECT_URL", "DATABASE_URL_UNPOOLED", "DATABASE_URL"] as const;

export function directDatabaseUrl(env: Partial<Record<string, string>> = process.env): string {
  for (const name of DIRECT_URL_VARIABLES) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return "";
}

/** 子プロセスの接続先を 1 つに固定する。.env の直接の接続先が、別のデータベースを指していても使われないようにする */
export const pinDatabase = (url: string) => ({ DATABASE_URL: url, DIRECT_URL: url, DATABASE_URL_UNPOOLED: "" });

/** ログに出すための、パスワードを除いた接続先(ホスト名とデータベース名) */
export function describeDatabase(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}${parsed.pathname}`;
  } catch {
    return "(接続先の形式が正しくありません)";
  }
}

/** 開発用の PC 上のデータベースか。デモデータの登録は、ここだけで認める */
export function isLocalDatabase(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname) || hostname.endsWith(".localhost");
  } catch {
    return false;
  }
}
