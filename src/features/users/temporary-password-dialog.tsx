"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type TemporaryPasswordDialogProps = {
  password: string | null;
  title: string;
  onClose: () => void;
};

export function TemporaryPasswordDialog({ password, title, onClose }: TemporaryPasswordDialogProps) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password ?? "");
      toast.success("仮パスワードをコピーしました");
    } catch {
      toast.error("コピーできませんでした。表示されている文字を控えてください。");
    }
  };

  return (
    <Dialog open={password !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        // 二度と表示できないため、画面外のクリックで誤って閉じないようにする
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            次の仮パスワードを本人に伝えてください。この画面を閉じると再表示できません。初回ログイン時に、本人が新しいパスワードを設定します。
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted px-4 py-3">
          <code data-testid="temporary-password" className="font-mono text-base tracking-wide select-all">
            {password}
          </code>
          <Button variant="outline" size="sm" onClick={copy}>
            <Copy />
            コピー
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>控えたので閉じる</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
