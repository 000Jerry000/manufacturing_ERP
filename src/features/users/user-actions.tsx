"use client";

import { Ban, KeyRound, Pencil, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { resetPasswordAction, setUserActiveAction } from "@/features/users/actions";
import { TemporaryPasswordDialog } from "@/features/users/temporary-password-dialog";

type UserActionsProps = { userId: string; name: string; isActive: boolean; isSelf: boolean };

export function UserActions({ userId, name, isActive, isSelf }: UserActionsProps) {
  const [isPending, startTransition] = useTransition();
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);

  const changeActive = () =>
    startTransition(async () => {
      const result = await setUserActiveAction({ userId, isActive: !isActive });
      if (!result.ok) toast.error(result.error);
      else toast.success(isActive ? "利用停止にしました" : "利用を再開しました");
    });

  const issuePassword = () =>
    startTransition(async () => {
      const result = await resetPasswordAction({ userId });
      if (!result.ok) toast.error(result.error);
      else setTemporaryPassword(result.data.temporaryPassword);
    });

  return (
    <>
      {!isSelf && (
        <>
          <ConfirmButton
            trigger={
              <Button variant="outline" disabled={isPending}>
                {isActive ? <Ban /> : <RotateCcw />}
                {isActive ? "利用停止" : "利用再開"}
              </Button>
            }
            title={isActive ? `${name} さんを利用停止にしますか?` : `${name} さんの利用を再開しますか?`}
            description={
              isActive
                ? "ログイン中の端末も直ちに使えなくなります。登録内容と操作の記録は残り、あとから利用を再開できます。"
                : "以前のパスワードとロールで、再びログインできるようになります。"
            }
            confirmLabel={isActive ? "利用停止にする" : "利用を再開する"}
            onConfirm={changeActive}
          />
          <ConfirmButton
            trigger={
              <Button variant="outline" disabled={isPending}>
                <KeyRound />
                仮パスワード発行
              </Button>
            }
            title={`${name} さんの仮パスワードを発行しますか?`}
            description="現在のパスワードは使えなくなり、ログイン中の端末もログアウトされます。"
            confirmLabel="発行する"
            onConfirm={issuePassword}
          />
        </>
      )}
      <Button asChild>
        <Link href={`/users/${userId}/edit`}>
          <Pencil />
          編集
        </Link>
      </Button>
      <TemporaryPasswordDialog
        password={temporaryPassword}
        title="仮パスワードを発行しました"
        onClose={() => setTemporaryPassword(null)}
      />
    </>
  );
}

type ConfirmButtonProps = {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
};

function ConfirmButton({ trigger, title, description, confirmLabel, onConfirm }: ConfirmButtonProps) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>キャンセル</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
