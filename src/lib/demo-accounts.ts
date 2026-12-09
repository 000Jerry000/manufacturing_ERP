import type { SystemRoleCode } from "@/lib/permissions";

/** デモ用の架空の社員。メールアドレスは実在しないドメイン(.example)を使う */
export const DEMO_ACCOUNTS = [
  { name: "高瀬 直人", nameKana: "タカセ ナオト", email: "admin@arctech.example", roleCodes: ["ADMIN"] },
  { name: "有坂 誠一", nameKana: "アリサカ セイイチ", email: "management@arctech.example", roleCodes: ["MANAGEMENT"] },
  { name: "宮下 彩花", nameKana: "ミヤシタ アヤカ", email: "sales@arctech.example", roleCodes: ["SALES"] },
  { name: "大槻 浩二", nameKana: "オオツキ コウジ", email: "production@arctech.example", roleCodes: ["PRODUCTION_MANAGER"] },
  { name: "三浦 拓海", nameKana: "ミウラ タクミ", email: "worker@arctech.example", roleCodes: ["PRODUCTION_WORKER"] },
  { name: "長谷部 美咲", nameKana: "ハセベ ミサキ", email: "purchasing@arctech.example", roleCodes: ["PURCHASING"] },
  { name: "古川 理恵", nameKana: "フルカワ リエ", email: "accounting@arctech.example", roleCodes: ["ACCOUNTING"] },
  { name: "堀内 健太", nameKana: "ホリウチ ケンタ", email: "warehouse@arctech.example", roleCodes: ["WAREHOUSE"] },
  { name: "白石 由紀", nameKana: "シライシ ユキ", email: "hr@arctech.example", roleCodes: ["HR"] },
] as const satisfies readonly {
  name: string;
  nameKana: string;
  email: string;
  roleCodes: readonly SystemRoleCode[];
}[];
