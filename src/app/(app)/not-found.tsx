import Link from "next/link";
import { MessagePage } from "@/components/common/message-page";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <MessagePage title="ページが見つかりません">
      <p>URLが変わったか、対象のデータが存在しない可能性があります。</p>
      <Button asChild>
        <Link href="/">ホームへ戻る</Link>
      </Button>
    </MessagePage>
  );
}
