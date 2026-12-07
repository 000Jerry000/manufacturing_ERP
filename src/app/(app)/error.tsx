"use client";

import { MessagePage } from "@/components/common/message-page";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <MessagePage title="画面を表示できませんでした">
      <p>
        時間をおいて再度お試しください。繰り返し発生する場合は、システム管理者にお知らせください。
        {error.digest && <span className="mt-1 block">エラー番号: {error.digest}</span>}
      </p>
      <Button onClick={reset}>再読み込み</Button>
    </MessagePage>
  );
}
