import { NAVIGATION_START } from "@/components/shell/navigation-state";

/** 画面の移動が始まったことを、読み込み中の表示(MainContent)に知らせる */
export function onRouterTransitionStart(url: string) {
  window.dispatchEvent(new CustomEvent(NAVIGATION_START, { detail: url }));
}
