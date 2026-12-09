import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 全画面がログインユーザーごとの最新データ(在庫・残高など)を表示するため、
  // キャッシュ前提の Cache Components は使わず、常にリクエスト時に描画する。
  cacheComponents: false,
  poweredByHeader: false,
  // PDF に埋め込む日本語フォントを、サーバーレス環境の実行ファイルにも含める
  outputFileTracingIncludes: {
    "/**/pdf": ["./assets/fonts/*.ttf"],
  },
  experimental: {
    authInterrupts: true,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
