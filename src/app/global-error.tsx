"use client";

import { ErrorPage } from "@/components/common/error-page";
import "./globals.css";

/** ほかのエラー画面も表示できないときの画面。全体の枠を使えないため、html から描く */
export default function GlobalError(props: { error: unknown; retry: () => void }) {
  return (
    <html lang="ja">
      <body>
        <title>画面を表示できませんでした</title>
        <main className="px-4">
          <ErrorPage {...props} />
        </main>
      </body>
    </html>
  );
}
