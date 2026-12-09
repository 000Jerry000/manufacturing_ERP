"use client";

import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { MessagePage } from "@/components/common/message-page";
import { Button } from "@/components/ui/button";

type ErrorPageProps = { error: unknown; retry: () => void };

/** 想定外のエラーの画面。retry はサーバーから読み込み直す(reset は、失敗した結果のまま描き直すだけ) */
export function ErrorPage({ error, retry, children }: ErrorPageProps & { children?: ReactNode }) {
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
  return (
    <MessagePage
      kind="error"
      title="画面を表示できませんでした"
      action={
        <>
          {children}
          <Button onClick={() => retry()}>
            <RotateCw />
            再読み込み
          </Button>
        </>
      }
    >
      <p>時間をおいて再度お試しください。繰り返し発生する場合は、システム管理者にお知らせください。</p>
      {digest && <p className="text-xs">エラー番号: {digest}</p>}
    </MessagePage>
  );
}
