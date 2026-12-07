"use client";

import { useEffect, useRef, useState } from "react";
import type { ActionResult } from "@/lib/action-result";

type SearchState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; data: T }
  | { status: "error"; message: string };

const DEBOUNCE_MS = 250;

/** 入力が落ち着いてから検索し、遅れて届いた古い結果で上書きしないようにする */
export function useDebouncedSearch<T>(load: (query: string) => Promise<ActionResult<T>>) {
  const [state, setState] = useState<SearchState<T>>({ status: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestRequest = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (query: string, { immediate = false } = {}) => {
    clearTimeout(timer.current);
    const request = ++latestRequest.current;
    setState({ status: "loading" });
    timer.current = setTimeout(
      async () => {
        const result = await load(query).catch(() => null);
        if (request !== latestRequest.current) return;
        if (!result) setState({ status: "error", message: "検索できませんでした。" });
        else if (!result.ok) setState({ status: "error", message: result.error });
        else setState({ status: "done", data: result.data });
      },
      immediate ? 0 : DEBOUNCE_MS,
    );
  };

  const reset = () => {
    clearTimeout(timer.current);
    latestRequest.current++;
    setState({ status: "idle" });
  };

  return { state, search, reset };
}
