"use client";

import { LogOut, Pencil, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/common/confirm-button";
import { FormField, fieldAria } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  reinstateEmployeeAction,
  removeEmployeeAction,
  retireEmployeeAction,
} from "@/features/employees/actions";
import { useSend } from "@/lib/use-send";

type EmployeeActionsProps = {
  id: string;
  name: string;
  isRetired: boolean;
  hasActiveAccount: boolean;
  today: string;
};

export function EmployeeActions({ id, name, isRetired, hasActiveAccount, today }: EmployeeActionsProps) {
  const router = useRouter();
  const send = useSend();
  const [isPending, startTransition] = useTransition();

  const remove = () =>
    startTransition(async () => {
      const result = await send(removeEmployeeAction, { id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`「${name}」を削除しました`);
      router.push("/employees");
    });

  const reinstate = () =>
    startTransition(async () => {
      const result = await send(reinstateEmployeeAction, { id });
      if (!result.ok) toast.error(result.error);
      else toast.success("退職処理を取り消しました");
    });

  return (
    <>
      <ConfirmButton
        trigger={
          <Button variant="outline" disabled={isPending}>
            <Trash2 />
            削除
          </Button>
        }
        title={`「${name}」を削除しますか?`}
        description="登録を誤ったときのための操作です。削除すると元に戻せません。退職した場合は「退職処理」を使ってください。"
        confirmLabel="削除する"
        destructive
        onConfirm={remove}
      />
      {isRetired ? (
        <ConfirmButton
          trigger={
            <Button variant="outline" disabled={isPending}>
              <RotateCcw />
              退職の取り消し
            </Button>
          }
          title={`${name} さんの退職処理を取り消しますか?`}
          description="在籍中に戻ります。ログインアカウントは利用停止のままなので、必要な場合はシステム管理者に再開を依頼してください。"
          confirmLabel="在籍中に戻す"
          onConfirm={reinstate}
        />
      ) : (
        <RetireDialog id={id} name={name} hasActiveAccount={hasActiveAccount} today={today} />
      )}
      <Button asChild>
        <Link href={`/employees/${id}/edit`}>
          <Pencil />
          編集
        </Link>
      </Button>
    </>
  );
}

type RetireDialogProps = Pick<EmployeeActionsProps, "id" | "name" | "hasActiveAccount" | "today">;

function RetireDialog({ id, name, hasActiveAccount, today }: RetireDialogProps) {
  const send = useSend();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string>();
  const [isPending, startTransition] = useTransition();

  const retire = () =>
    startTransition(async () => {
      const result = await send(retireEmployeeAction, { id, retirementDate: date });
      if (result.ok) {
        setOpen(false);
        toast.success("退職処理を行いました");
        return;
      }
      const fieldError = result.fieldErrors?.retirementDate;
      setError(fieldError);
      if (!fieldError) toast.error(result.error);
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <LogOut />
          退職処理
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{name} さんの退職処理</DialogTitle>
          <DialogDescription>
            担当者などの選択肢に表示されなくなります。
            {hasActiveAccount && "ログインアカウントも、直ちに利用停止になります。"}
          </DialogDescription>
        </DialogHeader>
        <FormField id="retirementDate" label="退職日" required error={error}>
          <Input
            type="date"
            max={today}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            {...fieldAria("retirementDate", error)}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            キャンセル
          </Button>
          <Button disabled={isPending} onClick={retire}>
            退職処理を行う
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
