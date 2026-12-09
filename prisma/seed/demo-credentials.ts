import type { DEMO_ACCOUNTS } from "@/lib/demo-accounts";

/**
 * 発表用のデモ環境(npm run demo:reset)のパスワード。
 * README に載せているため、このパソコンの中だけで動くデモ環境のほかでは使わない。
 * 開発用のデータベースとインターネットに公開するデモでは、DEMO_USER_PASSWORD を使う。
 */
export const DEMO_PASSWORDS: Record<(typeof DEMO_ACCOUNTS)[number]["email"], string> = {
  "admin@arctech.example": "Hotaru-Wakaba-6942",
  "management@arctech.example": "Suzume-Tombo-8993",
  "sales@arctech.example": "Akatsuki-Tsubame-4896",
  "production@arctech.example": "Minato-Kaede-7883",
  "worker@arctech.example": "Isaribi-Komorebi-7115",
  "purchasing@arctech.example": "Shigure-Kogane-8003",
  "accounting@arctech.example": "Asagiri-Nagisa-8485",
  "warehouse@arctech.example": "Kazaoto-Yuzuriha-8423",
  "hr@arctech.example": "Susuki-Yamabiko-2766",
};
