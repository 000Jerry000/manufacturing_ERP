import Link from "next/link";
import { MessagePage } from "@/components/common/message-page";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <MessagePage
      kind="missing"
      title="ページが見つかりません"
      action={
        <Button asChild>
          <Link href="/">ホームへ戻る</Link>
        </Button>
      }
    >
      <p>URLが変わったか、対象のデータが存在しない可能性があります。</p>
    </MessagePage>
  );
}
