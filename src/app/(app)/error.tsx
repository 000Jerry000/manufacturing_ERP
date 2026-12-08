"use client";

import { RotateCw } from "lucide-react";
import Link from "next/link";
import { MessagePage } from "@/components/common/message-page";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <MessagePage
      kind="error"
      title="画面を表示できませんでした"
      action={
        <>
          <Button variant="outline" asChild>
            <Link href="/">ホームへ戻る</Link>
          </Button>
          <Button onClick={reset}>
            <RotateCw />
            再読み込み
          </Button>
        </>
      }
    >
      <p>時間をおいて再度お試しください。繰り返し発生する場合は、システム管理者にお知らせください。</p>
      {error.digest && <p className="text-xs">エラー番号: {error.digest}</p>}
    </MessagePage>
  );
}
