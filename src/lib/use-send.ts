"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useRef } from "react";
import type { ActionResult } from "@/lib/action-result";

type Action<Input, Result> = (input: Input, key?: string) => Promise<ActionResult<Result>>;

/** 送信ごとの番号。crypto.randomUUID は、HTTPS でない社内のサーバーでは使えない */
function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/**
 * 登録や変更をサーバーに送る関数を返す。フォームとボタンは、サーバーアクションを直接呼ばずに、これを使う。
 *
 * 応答が届かなかったときは、登録が終わっていることもある。
 * 同じ内容をもう一度送ると、同じ番号を付けるため、サーバーは二重に登録せずに、前回の結果を返す。
 */
export function useSend() {
  const router = useRouter();
  const unsettled = useRef<{ action: unknown; content: string; key: string } | null>(null);

  return async <Input, Result>(action: Action<Input, Result>, input: Input): Promise<ActionResult<Result>> => {
    const content = JSON.stringify(input);
    const previous = unsettled.current;
    const isRepeat = previous?.action === action && previous.content === content;
    const key = isRepeat ? previous.key : newKey();
    unsettled.current = { action, content, key };
    try {
      const result = await action(input, key);
      if (result.ok || !result.isUnsettled) unsettled.current = null;
      // 前回の応答が届いていないときは、表示している内容も古い
      if (isRepeat && result.ok) router.refresh();
      return result;
    } catch (error) {
      unstable_rethrow(error);
      console.error(error);
      return {
        ok: false,
        error: "サーバーと通信できませんでした。もう一度押してください。送信が届いていた場合も、二重には登録されません。",
      };
    }
  };
}
