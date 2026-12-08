export const NAVIGATION_START = "erp:navigation-start";

/** メニューを細くしているかどうかを覚える Cookie。サーバーで読み、はじめから正しい幅で表示する */
export const SIDEBAR_COOKIE = "sidebar";

const ONE_YEAR = 60 * 60 * 24 * 365;

/** 画面の表示の設定だけに使う。業務のデータや認証の情報は入れないこと */
export function rememberDisplay(name: string, value: string, path = "/") {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=${path}; max-age=${ONE_YEAR}; samesite=lax`;
}
