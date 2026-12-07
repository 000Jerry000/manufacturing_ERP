"use client";

import { Ban, Pencil, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/common/confirm-button";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";

type MasterActionsProps = {
  id: string;
  name: string;
  isActive: boolean;
  /** 一覧の URL。削除後に戻り、編集画面は「/{id}/edit」とする */
  basePath: string;
  /** 停止の呼び名(取引停止、使用停止など) */
  stopLabel: string;
  stopDescription: string;
  setActive: (input: { id: string; isActive: boolean }) => Promise<ActionResult<void>>;
  remove: (input: { id: string }) => Promise<ActionResult<void>>;
  /** 編集画面の中に置く場合 */
  hideEdit?: boolean;
};

/** マスタの詳細画面に置く、停止・削除・編集のボタン */
export function MasterActions(props: MasterActionsProps) {
  const { id, name, isActive, basePath, stopLabel, stopDescription } = props;
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const changeActive = () =>
    startTransition(async () => {
      const result = await props.setActive({ id, isActive: !isActive });
      if (!result.ok) toast.error(result.error);
      else toast.success(isActive ? `${stopLabel}にしました` : "再開しました");
    });

  const remove = () =>
    startTransition(async () => {
      const result = await props.remove({ id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`「${name}」を削除しました`);
      router.push(basePath);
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
        description="登録を誤ったときのための操作です。削除すると元に戻せません。ほかのデータで使われている場合は削除できません。"
        confirmLabel="削除する"
        destructive
        onConfirm={remove}
      />
      <ConfirmButton
        trigger={
          <Button variant="outline" disabled={isPending}>
            {isActive ? <Ban /> : <RotateCcw />}
            {isActive ? stopLabel : "再開"}
          </Button>
        }
        title={isActive ? `「${name}」を${stopLabel}にしますか?` : `「${name}」を再開しますか?`}
        description={isActive ? stopDescription : "登録画面の選択肢に、再び表示されるようになります。"}
        confirmLabel={isActive ? `${stopLabel}にする` : "再開する"}
        onConfirm={changeActive}
      />
      {!props.hideEdit && (
        <Button asChild>
          <Link href={`${basePath}/${id}/edit`}>
            <Pencil />
            編集
          </Link>
        </Button>
      )}
    </>
  );
}
