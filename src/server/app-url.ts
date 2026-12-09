/** 公開 URL を決めるのに使う環境変数。VERCEL_ で始まるものは、Vercel が自動で設定する */
export type AppUrlEnvironment = {
  BETTER_AUTH_URL?: string;
  VERCEL_ENV?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
  VERCEL_BRANCH_URL?: string;
  VERCEL_URL?: string;
};

const httpsOrigin = (host: string | undefined) => (host?.trim() ? new URL(`https://${host.trim()}`).origin : null);

/**
 * ログインに使う公開 URL と、ログインを受け付ける接続元。
 *
 * BETTER_AUTH_URL があれば、それを使う(独自ドメインや、手元の PC)。
 * なければ Vercel の URL を使う。本番は本番用のドメイン、プレビューはブランチか、デプロイごとの URL。
 * 同じデプロイを指す Vercel の URL からのログインも受け付ける。どれも、このアプリだけが応答する。
 */
export function resolveAppUrl(env: AppUrlEnvironment): { baseUrl: string | null; trustedOrigins: string[] } {
  const isProduction = env.VERCEL_ENV === "production";
  const vercelOrigins = [
    isProduction ? httpsOrigin(env.VERCEL_PROJECT_PRODUCTION_URL) : null,
    httpsOrigin(env.VERCEL_BRANCH_URL),
    httpsOrigin(env.VERCEL_URL),
  ].filter((origin) => origin !== null);
  const explicit = env.BETTER_AUTH_URL?.trim();
  const baseUrl = explicit ? new URL(explicit).origin : (vercelOrigins[0] ?? null);
  return { baseUrl, trustedOrigins: [...new Set([...(baseUrl ? [baseUrl] : []), ...vercelOrigins])] };
}
