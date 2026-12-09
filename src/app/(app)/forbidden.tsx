import Link from "next/link";
import { MessagePage } from "@/components/common/message-page";
import { Button } from "@/components/ui/button";

export default function Forbidden() {
  return (
    <MessagePage
      kind="forbidden"
      title="この画面を表示する権限がありません"
      action={
        <Button asChild>
          <Link href="/">ホームへ戻る</Link>
        </Button>
      }
    >
      <p>業務で必要な場合は、システム管理者にロールの変更を依頼してください。</p>
    </MessagePage>
  );
}
