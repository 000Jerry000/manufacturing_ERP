/**
 * デモ用のマスタデータ。会社名・人名・住所・連絡先はすべて架空のもの。
 * 郵便番号 000-、市外局番の後が 000 の電話番号、.example のメールアドレス、T0 で始まる登録番号は
 * 実在しないため、誤って本物の連絡先になることはない。
 */
import type { CustomerFormValues } from "@/features/customers/schema";
import type { EmployeeFormValues } from "@/features/employees/schema";
import type { MaterialFormValues } from "@/features/materials/schema";
import type { ProductFormValues } from "@/features/products/schema";
import type { CreatePatternInput } from "@/features/schedules/schema";
import type { SupplierFormValues } from "@/features/suppliers/schema";

export const DEPARTMENTS = [
  "役員",
  "営業部",
  "生産管理部",
  "製造部",
  "品質保証部",
  "購買部",
  "物流部",
  "経理部",
  "総務人事部",
] as const;

type PatternSeed = Pick<CreatePatternInput, "code" | "name" | "startTime" | "endTime">;

/** 会社の所定の勤務時間(8:30〜17:30)のほかに使う勤務。休憩は、どれも昼の 1 時間 */
export const WORK_PATTERNS: PatternSeed[] = [
  { code: "EARLY", name: "早番", startTime: "07:30", endTime: "16:30" },
  { code: "LATE", name: "遅番", startTime: "10:30", endTime: "19:30" },
  { code: "PART", name: "パート", startTime: "09:00", endTime: "15:00" },
];

type EmployeeSeed = Pick<EmployeeFormValues, "code" | "name" | "nameKana" | "position" | "hireDate"> & {
  department: (typeof DEPARTMENTS)[number];
  employmentType?: EmployeeFormValues["employmentType"];
  /** ログインできる社員。デモ用アカウントのメールアドレスと一致させる */
  account?: string;
  retirementDate?: string;
  /** いつもの勤務パターン。省略すると、会社の所定の勤務時間になる */
  workPattern?: string;
};

export const EMPLOYEES: EmployeeSeed[] = [
  { code: "E0001", name: "有坂 誠一", nameKana: "アリサカ セイイチ", department: "役員", position: "代表取締役", hireDate: "1996-04-01", account: "management@arctech.example" },
  { code: "E0002", name: "高瀬 直人", nameKana: "タカセ ナオト", department: "総務人事部", position: "情報システム担当", hireDate: "2012-10-01", account: "admin@arctech.example" },
  { code: "E0003", name: "宮下 彩花", nameKana: "ミヤシタ アヤカ", department: "営業部", position: "主任", hireDate: "2016-04-01", account: "sales@arctech.example" },
  { code: "E0004", name: "大槻 浩二", nameKana: "オオツキ コウジ", department: "生産管理部", position: "部長", hireDate: "2003-04-01", account: "production@arctech.example" },
  { code: "E0005", name: "三浦 拓海", nameKana: "ミウラ タクミ", department: "製造部", position: "旋盤担当", hireDate: "2019-04-01", account: "worker@arctech.example" },
  { code: "E0006", name: "長谷部 美咲", nameKana: "ハセベ ミサキ", department: "購買部", position: "主任", hireDate: "2014-04-01", account: "purchasing@arctech.example" },
  { code: "E0007", name: "古川 理恵", nameKana: "フルカワ リエ", department: "経理部", position: "課長", hireDate: "2008-07-01", account: "accounting@arctech.example" },
  { code: "E0008", name: "堀内 健太", nameKana: "ホリウチ ケンタ", department: "物流部", position: "倉庫主任", hireDate: "2017-04-01", account: "warehouse@arctech.example" },
  { code: "E0009", name: "白石 由紀", nameKana: "シライシ ユキ", department: "総務人事部", position: "課長", hireDate: "2010-04-01", account: "hr@arctech.example" },
  { code: "E0010", name: "桐山 大輔", nameKana: "キリヤマ ダイスケ", department: "営業部", position: "部長", hireDate: "2001-04-01" },
  { code: "E0011", name: "小野寺 翼", nameKana: "オノデラ ツバサ", department: "営業部", position: "", hireDate: "2022-04-01" },
  { code: "E0012", name: "村瀬 恵美", nameKana: "ムラセ エミ", department: "生産管理部", position: "工程計画担当", hireDate: "2015-04-01" },
  { code: "E0013", name: "石塚 昭夫", nameKana: "イシヅカ アキオ", department: "製造部", position: "製造部長", hireDate: "1998-04-01" },
  { code: "E0014", name: "平野 亮", nameKana: "ヒラノ リョウ", department: "製造部", position: "マシニング担当", hireDate: "2013-04-01" },
  { code: "E0015", name: "グエン ヴァン ミン", nameKana: "グエン ヴァン ミン", department: "製造部", position: "マシニング担当", hireDate: "2021-10-01", employmentType: "CONTRACT" },
  { code: "E0016", name: "川端 千尋", nameKana: "カワバタ チヒロ", department: "製造部", position: "研削担当", hireDate: "2018-04-01" },
  { code: "E0017", name: "西尾 和子", nameKana: "ニシオ カズコ", department: "製造部", position: "組立担当", hireDate: "2016-09-01", employmentType: "PART_TIME", workPattern: "PART" },
  { code: "E0018", name: "藤代 慎也", nameKana: "フジシロ シンヤ", department: "品質保証部", position: "課長", hireDate: "2006-04-01" },
  { code: "E0019", name: "岸本 真央", nameKana: "キシモト マオ", department: "品質保証部", position: "検査担当", hireDate: "2020-04-01" },
  { code: "E0020", name: "戸田 隆", nameKana: "トダ タカシ", department: "物流部", position: "出荷担当", hireDate: "2023-06-01", employmentType: "TEMPORARY" },
  { code: "E0021", name: "須藤 正", nameKana: "スドウ タダシ", department: "製造部", position: "旋盤担当", hireDate: "1990-04-01", retirementDate: "2026-03-31" },
];

type CustomerSeed = Pick<
  CustomerFormValues,
  "code" | "name" | "nameKana" | "address" | "phone" | "email" | "contactDepartment" | "contactName"
> &
  Partial<Pick<CustomerFormValues, "taxRounding" | "salesRecognition" | "notes">> & {
    /** 締日、支払月、支払日(末日は 31) */
    terms: [string, string, string];
    creditLimit: string;
    salesRep: string;
    isActive?: false;
  };

export const CUSTOMERS: CustomerSeed[] = [
  { code: "C0001", name: "ヒナセ精機株式会社", nameKana: "ヒナセセイキ", address: "長野県架空市北原 101", phone: "026-000-1001", email: "purchase@hinase.example", contactDepartment: "資材部", contactName: "野村", terms: ["31", "1", "31"], creditLimit: "15000000", salesRep: "E0010", salesRecognition: "ACCEPTANCE", notes: "半導体製造装置向け。納品書に検収番号の記入欄が必要。" },
  { code: "C0002", name: "株式会社アオミネ工作機械", nameKana: "アオミネコウサクキカイ", address: "愛知県架空市東浜町 2-14", phone: "052-000-1002", email: "order@aomine.example", contactDepartment: "購買課", contactName: "滝沢", terms: ["20", "1", "31"], creditLimit: "20000000", salesRep: "E0010" },
  { code: "C0003", name: "トオノセ油圧工業株式会社", nameKana: "トオノセユアツコウギョウ", address: "静岡県架空市港南 3-8", phone: "054-000-1003", email: "buhin@toonose.example", contactDepartment: "生産管理課", contactName: "安西", terms: ["31", "2", "10"], creditLimit: "12000000", salesRep: "E0003" },
  { code: "C0004", name: "株式会社セイラン医療機器", nameKana: "セイランイリョウキキ", address: "東京都架空区青嵐台 4-5-6", phone: "03-0000-1004", email: "procurement@seiran.example", contactDepartment: "調達部", contactName: "神谷", terms: ["31", "1", "31"], creditLimit: "18000000", salesRep: "E0003", salesRecognition: "ACCEPTANCE", notes: "材料証明書と検査成績書を毎回添付する。" },
  { code: "C0005", name: "ミドウロボテック株式会社", nameKana: "ミドウロボテック", address: "岐阜県架空市工業台 7", phone: "058-000-1005", email: "parts@midou.example", contactDepartment: "購買グループ", contactName: "堀田", terms: ["25", "1", "25"], creditLimit: "10000000", salesRep: "E0003" },
  { code: "C0006", name: "ナギサワ搬送システム株式会社", nameKana: "ナギサワハンソウシステム", address: "埼玉県架空市流通団地 11-2", phone: "048-000-1006", email: "shizai@nagisawa.example", contactDepartment: "資材課", contactName: "大谷", terms: ["20", "1", "20"], creditLimit: "8000000", salesRep: "E0011" },
  { code: "C0007", name: "株式会社ホクレイ計測", nameKana: "ホクレイケイソク", address: "新潟県架空市雪見町 5-1", phone: "025-000-1007", email: "kobai@hokurei.example", contactDepartment: "購買課", contactName: "五十嵐", terms: ["31", "1", "31"], creditLimit: "5000000", salesRep: "E0011", taxRounding: "ROUND" },
  { code: "C0008", name: "サザナミ自動車部品株式会社", nameKana: "サザナミジドウシャブヒン", address: "愛知県架空市西波 88", phone: "0565-00-1008", email: "seisan@sazanami.example", contactDepartment: "生産技術部", contactName: "加納", terms: ["31", "2", "31"], creditLimit: "25000000", salesRep: "E0010" },
  { code: "C0009", name: "株式会社ユウヅキ電装", nameKana: "ユウヅキデンソウ", address: "群馬県架空市月野 9-3", phone: "027-000-1009", email: "denso@yuzuki.example", contactDepartment: "購買部", contactName: "関口", terms: ["15", "1", "15"], creditLimit: "6000000", salesRep: "E0011" },
  { code: "C0010", name: "イズモリ航空部品株式会社", nameKana: "イズモリコウクウブヒン", address: "岐阜県架空市翼町 1", phone: "058-000-1010", email: "supply@izumori.example", contactDepartment: "サプライチェーン部", contactName: "日比野", terms: ["31", "2", "31"], creditLimit: "15000000", salesRep: "E0010", salesRecognition: "ACCEPTANCE" },
  { code: "C0011", name: "株式会社フタバネ包装機械", nameKana: "フタバネホウソウキカイ", address: "大阪府架空市中葉 6-12", phone: "06-0000-1011", email: "parts@futabane.example", contactDepartment: "製造部", contactName: "西川", terms: ["20", "1", "31"], creditLimit: "7000000", salesRep: "E0003" },
  { code: "C0012", name: "アサナギ光学株式会社", nameKana: "アサナギコウガク", address: "長野県架空市湖畔 20-4", phone: "0266-00-1012", email: "optics@asanagi.example", contactDepartment: "資材部", contactName: "両角", terms: ["31", "1", "31"], creditLimit: "9000000", salesRep: "E0011" },
  { code: "C0013", name: "株式会社コハクノ製作所", nameKana: "コハクノセイサクショ", address: "兵庫県架空市琥珀町 2-2", phone: "078-000-1013", email: "pump@kohakuno.example", contactDepartment: "ポンプ事業部", contactName: "井上", terms: ["31", "1", "20"], creditLimit: "10000000", salesRep: "E0003", taxRounding: "ROUND" },
  { code: "C0014", name: "シオミネ産業機器株式会社", nameKana: "シオミネサンギョウキキ", address: "神奈川県架空市汐見 15-7", phone: "045-000-1014", email: "kiki@shiomine.example", contactDepartment: "購買課", contactName: "小川", terms: ["10", "1", "10"], creditLimit: "4000000", salesRep: "E0011" },
  { code: "C0015", name: "有限会社オトワノ試作工房", nameKana: "オトワノシサクコウボウ", address: "長野県架空市音羽野 3-3", phone: "026-000-1015", email: "studio@otowano.example", contactDepartment: "", contactName: "音羽野", terms: ["31", "1", "31"], creditLimit: "1000000", salesRep: "E0011" },
  { code: "C0016", name: "株式会社カスミガネ工業", nameKana: "カスミガネコウギョウ", address: "山梨県架空市霞台 8", phone: "055-000-1016", email: "info@kasumigane.example", contactDepartment: "総務部", contactName: "", terms: ["31", "1", "31"], creditLimit: "0", salesRep: "E0010", isActive: false, notes: "廃業のため取引停止。" },
];

type SupplierSeed = Pick<
  SupplierFormValues,
  "code" | "name" | "nameKana" | "category" | "address" | "phone" | "email" | "contactName"
> &
  Partial<Pick<SupplierFormValues, "notes">> & { terms: [string, string, string]; registrationNumber: string };

export const SUPPLIERS: SupplierSeed[] = [
  { code: "S0001", name: "株式会社ミネユキ鋼材", nameKana: "ミネユキコウザイ", category: "MATERIAL", address: "長野県架空市鉄町 1-1", phone: "026-000-2001", email: "sales@mineyuki.example", contactName: "丸山", terms: ["31", "1", "31"], registrationNumber: "T4000000002001" },
  { code: "S0002", name: "アルトワ金属株式会社", nameKana: "アルトワキンゾク", category: "MATERIAL", address: "富山県架空市軽銀 4-6", phone: "076-000-2002", email: "order@altowa.example", contactName: "中田", terms: ["20", "1", "20"], registrationNumber: "T3000000002002" },
  { code: "S0003", name: "ハクレイノステンレス株式会社", nameKana: "ハクレイノステンレス", category: "MATERIAL", address: "大阪府架空市白嶺 10-5", phone: "06-0000-2003", email: "stainless@hakureino.example", contactName: "森本", terms: ["31", "1", "31"], registrationNumber: "T2000000002003" },
  { code: "S0004", name: "株式会社ソウヒ樹脂", nameKana: "ソウヒジュシ", category: "MATERIAL", address: "埼玉県架空市蒼氷 2-9", phone: "048-000-2004", email: "resin@souhi.example", contactName: "栗原", terms: ["31", "1", "31"], registrationNumber: "T1000000002004" },
  { code: "S0005", name: "株式会社ネジハナ商会", nameKana: "ネジハナショウカイ", category: "PARTS", address: "長野県架空市花町 7-2", phone: "026-000-2005", email: "neji@nejihana.example", contactName: "花岡", terms: ["20", "1", "10"], registrationNumber: "T9000000002005" },
  { code: "S0006", name: "株式会社クルリノ軸受", nameKana: "クルリノジクウケ", category: "PARTS", address: "愛知県架空市回町 3-3", phone: "052-000-2006", email: "bearing@kururino.example", contactName: "近藤", terms: ["31", "1", "31"], registrationNumber: "T8000000002006" },
  { code: "S0007", name: "有限会社ギンセツ表面処理", nameKana: "ギンセツヒョウメンショリ", category: "SUBCONTRACT", address: "長野県架空市銀雪 5", phone: "026-000-2007", email: "mekki@ginsetsu.example", contactName: "北沢", terms: ["31", "1", "20"], registrationNumber: "T7000000002007", notes: "無電解ニッケルめっき、アルマイト。納期は中3日。" },
  { code: "S0008", name: "ヒダマリノ熱処理株式会社", nameKana: "ヒダマリノネツショリ", category: "SUBCONTRACT", address: "長野県架空市日向 12-8", phone: "0263-00-2008", email: "netsu@hidamarino.example", contactName: "柳沢", terms: ["31", "1", "31"], registrationNumber: "T6000000002008", notes: "焼入れ・焼戻し、高周波焼入れ。硬度測定表を添付してもらう。" },
  { code: "S0009", name: "株式会社ミガキノ研磨", nameKana: "ミガキノケンマ", category: "SUBCONTRACT", address: "新潟県架空市磨町 6-1", phone: "0256-00-2009", email: "kenma@migakino.example", contactName: "渡辺", terms: ["20", "1", "31"], registrationNumber: "T5000000002009" },
  { code: "S0010", name: "ツナグノ工具商事株式会社", nameKana: "ツナグノコウグショウジ", category: "PARTS", address: "東京都架空区繋 8-8-1", phone: "03-0000-2010", email: "tool@tsunaguno.example", contactName: "吉田", terms: ["31", "1", "31"], registrationNumber: "" },
];

type MaterialSeed = Pick<
  MaterialFormValues,
  "code" | "name" | "grade" | "dimensions" | "unit" | "standardCost" | "orderLot" | "safetyStock" | "leadTimeDays"
> & { category: string; supplier: string; isActive?: false };

/** 発注点は、安全在庫の 1.2 倍にする。運用を始めたら、材料の画面に出る目安に合わせて見直す */
export const MATERIALS: MaterialSeed[] = [
  { code: "M00001", name: "丸鋼 S45C φ20", category: "STEEL", grade: "S45C", dimensions: "φ20×4000", unit: "m", standardCost: "620", orderLot: "4", safetyStock: "20", leadTimeDays: "3", supplier: "S0001" },
  { code: "M00002", name: "丸鋼 S45C φ30", category: "STEEL", grade: "S45C", dimensions: "φ30×4000", unit: "m", standardCost: "1180", orderLot: "4", safetyStock: "40", leadTimeDays: "3", supplier: "S0001" },
  { code: "M00003", name: "丸鋼 S45C φ50", category: "STEEL", grade: "S45C", dimensions: "φ50×4000", unit: "m", standardCost: "3050", orderLot: "4", safetyStock: "12", leadTimeDays: "3", supplier: "S0001" },
  { code: "M00004", name: "丸鋼 SCM435 φ25", category: "STEEL", grade: "SCM435", dimensions: "φ25×4000", unit: "m", standardCost: "1240", orderLot: "4", safetyStock: "12", leadTimeDays: "4", supplier: "S0001" },
  { code: "M00005", name: "丸鋼 SCM435 φ40", category: "STEEL", grade: "SCM435", dimensions: "φ40×4000", unit: "m", standardCost: "2780", orderLot: "4", safetyStock: "24", leadTimeDays: "4", supplier: "S0001" },
  { code: "M00006", name: "研磨棒鋼 SUJ2 φ12", category: "STEEL", grade: "SUJ2", dimensions: "φ12×3000", unit: "m", standardCost: "980", orderLot: "3", safetyStock: "60", leadTimeDays: "5", supplier: "S0001" },
  { code: "M00007", name: "平鋼 SS400 9×50", category: "STEEL", grade: "SS400", dimensions: "t9×50×5500", unit: "m", standardCost: "760", orderLot: "5.5", safetyStock: "11", leadTimeDays: "3", supplier: "S0001" },
  { code: "M00008", name: "鋼板 SS400 t12", category: "STEEL", grade: "SS400", dimensions: "t12 切板", unit: "kg", standardCost: "165", orderLot: "50", safetyStock: "100", leadTimeDays: "3", supplier: "S0001" },
  { code: "M00009", name: "鋼板 S50C t20", category: "STEEL", grade: "S50C", dimensions: "t20 切板", unit: "kg", standardCost: "240", orderLot: "20", safetyStock: "60", leadTimeDays: "4", supplier: "S0001" },
  { code: "M00010", name: "工具鋼 SKD11 t25", category: "STEEL", grade: "SKD11", dimensions: "t25 切板", unit: "kg", standardCost: "1350", orderLot: "5", safetyStock: "10", leadTimeDays: "7", supplier: "S0001" },
  { code: "M00011", name: "ステンレス丸棒 SUS303 φ10", category: "STAINLESS", grade: "SUS303", dimensions: "φ10×4000", unit: "m", standardCost: "640", orderLot: "4", safetyStock: "40", leadTimeDays: "4", supplier: "S0003" },
  { code: "M00012", name: "ステンレス丸棒 SUS303 φ16", category: "STAINLESS", grade: "SUS303", dimensions: "φ16×4000", unit: "m", standardCost: "1420", orderLot: "4", safetyStock: "16", leadTimeDays: "4", supplier: "S0003" },
  { code: "M00013", name: "ステンレス丸棒 SUS304 φ25", category: "STAINLESS", grade: "SUS304", dimensions: "φ25×4000", unit: "m", standardCost: "3180", orderLot: "4", safetyStock: "16", leadTimeDays: "4", supplier: "S0003" },
  { code: "M00014", name: "ステンレス丸棒 SUS304 φ40", category: "STAINLESS", grade: "SUS304", dimensions: "φ40×4000", unit: "m", standardCost: "7600", orderLot: "4", safetyStock: "12", leadTimeDays: "5", supplier: "S0003" },
  { code: "M00015", name: "ステンレス丸棒 SUS316L φ20", category: "STAINLESS", grade: "SUS316L", dimensions: "φ20×4000", unit: "m", standardCost: "3450", orderLot: "4", safetyStock: "16", leadTimeDays: "7", supplier: "S0003" },
  { code: "M00016", name: "ステンレス丸棒 SUS440C φ16", category: "STAINLESS", grade: "SUS440C", dimensions: "φ16×3000", unit: "m", standardCost: "2900", orderLot: "3", safetyStock: "18", leadTimeDays: "10", supplier: "S0003" },
  { code: "M00017", name: "ステンレス板 SUS304 t3", category: "STAINLESS", grade: "SUS304", dimensions: "t3 切板", unit: "kg", standardCost: "720", orderLot: "10", safetyStock: "20", leadTimeDays: "4", supplier: "S0003" },
  { code: "M00018", name: "アルミ丸棒 A5056 φ20", category: "ALUMINUM", grade: "A5056", dimensions: "φ20×4000", unit: "m", standardCost: "860", orderLot: "4", safetyStock: "16", leadTimeDays: "4", supplier: "S0002" },
  { code: "M00019", name: "アルミ丸棒 A5056 φ40", category: "ALUMINUM", grade: "A5056", dimensions: "φ40×4000", unit: "m", standardCost: "3100", orderLot: "4", safetyStock: "16", leadTimeDays: "4", supplier: "S0002" },
  { code: "M00020", name: "アルミ丸棒 A2017 φ30", category: "ALUMINUM", grade: "A2017", dimensions: "φ30×4000", unit: "m", standardCost: "2050", orderLot: "4", safetyStock: "8", leadTimeDays: "5", supplier: "S0002" },
  { code: "M00021", name: "アルミ板 A5052 t10", category: "ALUMINUM", grade: "A5052", dimensions: "t10 切板", unit: "kg", standardCost: "980", orderLot: "10", safetyStock: "50", leadTimeDays: "4", supplier: "S0002" },
  { code: "M00022", name: "アルミ板 A5052 t20", category: "ALUMINUM", grade: "A5052", dimensions: "t20 切板", unit: "kg", standardCost: "990", orderLot: "10", safetyStock: "60", leadTimeDays: "4", supplier: "S0002" },
  { code: "M00023", name: "アルミ板 A7075 t15", category: "ALUMINUM", grade: "A7075", dimensions: "t15 切板", unit: "kg", standardCost: "2150", orderLot: "10", safetyStock: "30", leadTimeDays: "10", supplier: "S0002" },
  { code: "M00024", name: "真鍮丸棒 C3604 φ12", category: "COPPER", grade: "C3604", dimensions: "φ12×2500", unit: "m", standardCost: "1150", orderLot: "2.5", safetyStock: "15", leadTimeDays: "5", supplier: "S0002" },
  { code: "M00025", name: "真鍮丸棒 C3604 φ20", category: "COPPER", grade: "C3604", dimensions: "φ20×2500", unit: "m", standardCost: "3050", orderLot: "2.5", safetyStock: "10", leadTimeDays: "5", supplier: "S0002" },
  { code: "M00026", name: "銅板 C1100 t5", category: "COPPER", grade: "C1100", dimensions: "t5 切板", unit: "kg", standardCost: "1980", orderLot: "5", safetyStock: "5", leadTimeDays: "7", supplier: "S0002" },
  { code: "M00027", name: "樹脂丸棒 POM φ30", category: "RESIN", grade: "POM", dimensions: "φ30×1000", unit: "m", standardCost: "1350", orderLot: "1", safetyStock: "5", leadTimeDays: "5", supplier: "S0004" },
  { code: "M00028", name: "樹脂板 POM t10", category: "RESIN", grade: "POM", dimensions: "t10 切板", unit: "kg", standardCost: "1250", orderLot: "5", safetyStock: "10", leadTimeDays: "5", supplier: "S0004" },
  { code: "M00029", name: "樹脂丸棒 PEEK φ20", category: "RESIN", grade: "PEEK", dimensions: "φ20×1000", unit: "m", standardCost: "21500", orderLot: "1", safetyStock: "3", leadTimeDays: "14", supplier: "S0004" },
  { code: "M00030", name: "樹脂板 PA6 t15", category: "RESIN", grade: "PA6", dimensions: "t15 切板", unit: "kg", standardCost: "1780", orderLot: "5", safetyStock: "5", leadTimeDays: "5", supplier: "S0004" },
  { code: "M00031", name: "六角穴付ボルト M4×12", category: "PURCHASED_PART", grade: "SCM435", dimensions: "M4×12", unit: "個", standardCost: "6", orderLot: "100", safetyStock: "500", leadTimeDays: "2", supplier: "S0005" },
  { code: "M00032", name: "六角穴付ボルト M6×20", category: "PURCHASED_PART", grade: "SCM435", dimensions: "M6×20", unit: "個", standardCost: "11", orderLot: "100", safetyStock: "500", leadTimeDays: "2", supplier: "S0005" },
  { code: "M00033", name: "平行ピン φ4×16", category: "PURCHASED_PART", grade: "SUJ2", dimensions: "φ4×16", unit: "個", standardCost: "18", orderLot: "50", safetyStock: "100", leadTimeDays: "2", supplier: "S0005" },
  { code: "M00034", name: "深溝玉軸受 6201", category: "PURCHASED_PART", grade: "", dimensions: "12×32×10", unit: "個", standardCost: "280", orderLot: "10", safetyStock: "80", leadTimeDays: "5", supplier: "S0006" },
  { code: "M00035", name: "深溝玉軸受 6804", category: "PURCHASED_PART", grade: "", dimensions: "20×32×7", unit: "個", standardCost: "640", orderLot: "10", safetyStock: "40", leadTimeDays: "5", supplier: "S0006" },
  { code: "M00036", name: "Oリング P20", category: "PURCHASED_PART", grade: "NBR", dimensions: "P20", unit: "個", standardCost: "35", orderLot: "50", safetyStock: "100", leadTimeDays: "3", supplier: "S0006" },
  { code: "M00037", name: "圧縮コイルばね φ8×25", category: "PURCHASED_PART", grade: "SUS304-WPB", dimensions: "φ8×25", unit: "個", standardCost: "62", orderLot: "20", safetyStock: "100", leadTimeDays: "7", supplier: "S0005" },
  { code: "M00038", name: "水溶性切削油", category: "CONSUMABLE", grade: "", dimensions: "18L缶", unit: "L", standardCost: "620", orderLot: "18", safetyStock: "36", leadTimeDays: "2", supplier: "S0010" },
  { code: "M00039", name: "防錆油", category: "CONSUMABLE", grade: "", dimensions: "4L缶", unit: "L", standardCost: "880", orderLot: "4", safetyStock: "8", leadTimeDays: "2", supplier: "S0010" },
  { code: "M00040", name: "部品梱包用トレー", category: "CONSUMABLE", grade: "PP", dimensions: "300×200×40", unit: "枚", standardCost: "85", orderLot: "50", safetyStock: "200", leadTimeDays: "5", supplier: "S0010" },
  { code: "M00041", name: "快削鋼丸棒 SUM24L φ16(鉛入り)", category: "STEEL", grade: "SUM24L", dimensions: "φ16×4000", unit: "m", standardCost: "540", orderLot: "4", safetyStock: "0", leadTimeDays: "4", supplier: "S0001", isActive: false },
];

/** 部材のコード、数量、ロス率(%) */
type BomSeed = [component: string, quantity: string, lossRate: string];

type ProductSeed = Pick<
  ProductFormValues,
  "code" | "name" | "drawingNumber" | "revision" | "standardCost" | "standardPrice" | "leadTimeDays"
> & { category: string; safetyStock?: string; customer?: string; bom: BomSeed[] };

/** ほかの製品の部材になるものは、使う側より先に並べる */
export const PRODUCTS: ProductSeed[] = [
  { code: "P00001", name: "ガイドシャフト φ12×180", category: "PRECISION_PART", drawingNumber: "AT-1001", revision: "B", standardCost: "980", standardPrice: "1450", leadTimeDays: "7", safetyStock: "50", bom: [["M00006", "0.185", "3"]] },
  { code: "P00002", name: "スピンドルシャフト φ40×310", category: "PRECISION_PART", drawingNumber: "AT-1002", revision: "C", customer: "C0002", standardCost: "6800", standardPrice: "9800", leadTimeDays: "14", bom: [["M00005", "0.315", "5"]] },
  { code: "P00003", name: "油圧バルブスプール φ16", category: "PRECISION_PART", drawingNumber: "AT-1003", revision: "A", customer: "C0003", standardCost: "2650", standardPrice: "3900", leadTimeDays: "12", safetyStock: "30", bom: [["M00016", "0.105", "5"]] },
  { code: "P00004", name: "油圧バルブスリーブ", category: "PRECISION_PART", drawingNumber: "AT-1004", revision: "A", customer: "C0003", standardCost: "2900", standardPrice: "4200", leadTimeDays: "12", safetyStock: "30", bom: [["M00005", "0.088", "5"]] },
  { code: "P00005", name: "センサーハウジング SUS316L", category: "PRECISION_PART", drawingNumber: "AT-1005", revision: "D", customer: "C0007", standardCost: "1850", standardPrice: "2800", leadTimeDays: "10", bom: [["M00015", "0.045", "8"]] },
  { code: "P00006", name: "ノズルボディ 真鍮", category: "PRECISION_PART", drawingNumber: "AT-1006", revision: "A", customer: "C0013", standardCost: "620", standardPrice: "950", leadTimeDays: "7", safetyStock: "100", bom: [["M00024", "0.042", "5"]] },
  { code: "P00007", name: "ロータリージョイント軸", category: "PRECISION_PART", drawingNumber: "AT-1007", revision: "B", customer: "C0005", standardCost: "4100", standardPrice: "5900", leadTimeDays: "12", bom: [["M00013", "0.14", "5"]] },
  { code: "P00008", name: "ロボットアームフランジ", category: "PRECISION_PART", drawingNumber: "AT-1008", revision: "C", customer: "C0005", standardCost: "5400", standardPrice: "7900", leadTimeDays: "14", bom: [["M00023", "0.85", "10"]] },
  { code: "P00009", name: "レンズ鏡筒 φ38", category: "PRECISION_PART", drawingNumber: "AT-1009", revision: "A", customer: "C0012", standardCost: "2250", standardPrice: "3400", leadTimeDays: "10", bom: [["M00019", "0.062", "5"]] },
  { code: "P00010", name: "搬送ローラー軸 φ28×350", category: "PRECISION_PART", drawingNumber: "AT-1010", revision: "B", customer: "C0006", standardCost: "1650", standardPrice: "2380", leadTimeDays: "7", safetyStock: "40", bom: [["M00002", "0.355", "3"]] },
  { code: "P00011", name: "ローラーブラケット", category: "PRECISION_PART", drawingNumber: "AT-1011", revision: "A", customer: "C0006", standardCost: "1480", standardPrice: "2150", leadTimeDays: "7", safetyStock: "40", bom: [["M00021", "0.42", "10"]] },
  { code: "P00012", name: "コネクタピン SUS303", category: "PRECISION_PART", drawingNumber: "AT-1012", revision: "E", customer: "C0004", standardCost: "480", standardPrice: "760", leadTimeDays: "10", safetyStock: "200", bom: [["M00011", "0.036", "5"]] },
  { code: "P00013", name: "医療機器用クランプ", category: "PRECISION_PART", drawingNumber: "AT-1013", revision: "B", customer: "C0004", standardCost: "2700", standardPrice: "4100", leadTimeDays: "14", bom: [["M00015", "0.06", "8"]] },
  { code: "P00014", name: "薄肉スペーサー A7075", category: "PRECISION_PART", drawingNumber: "AT-1014", revision: "A", customer: "C0010", standardCost: "1680", standardPrice: "2600", leadTimeDays: "14", bom: [["M00023", "0.12", "12"]] },
  { code: "P00015", name: "絶縁スペーサー PEEK", category: "PRECISION_PART", drawingNumber: "AT-1015", revision: "A", customer: "C0009", standardCost: "1250", standardPrice: "1900", leadTimeDays: "10", bom: [["M00029", "0.025", "5"]] },
  { code: "P00016", name: "電極端子 真鍮", category: "PRECISION_PART", drawingNumber: "AT-1016", revision: "C", customer: "C0009", standardCost: "540", standardPrice: "820", leadTimeDays: "7", safetyStock: "100", bom: [["M00025", "0.032", "5"]] },
  { code: "P00017", name: "ポンプ主軸 φ38×215", category: "PRECISION_PART", drawingNumber: "AT-1017", revision: "B", customer: "C0013", standardCost: "5600", standardPrice: "8100", leadTimeDays: "12", bom: [["M00014", "0.22", "3"]] },
  { code: "P00018", name: "包装機用カムプレート", category: "PRECISION_PART", drawingNumber: "AT-1018", revision: "A", customer: "C0011", standardCost: "3800", standardPrice: "5500", leadTimeDays: "12", bom: [["M00009", "1.9", "10"]] },
  { code: "P00019", name: "スライダーベース(加工品)", category: "SEMI_FINISHED", drawingNumber: "AT-2001", revision: "B", standardCost: "3900", standardPrice: "0", leadTimeDays: "8", safetyStock: "10", bom: [["M00022", "1.4", "10"]] },
  { code: "P00020", name: "スライダーテーブル(加工品)", category: "SEMI_FINISHED", drawingNumber: "AT-2002", revision: "B", standardCost: "2600", standardPrice: "0", leadTimeDays: "8", safetyStock: "10", bom: [["M00021", "0.8", "10"]] },
  { code: "P00021", name: "エアチャック本体(加工品)", category: "SEMI_FINISHED", drawingNumber: "AT-2003", revision: "A", standardCost: "2450", standardPrice: "0", leadTimeDays: "8", safetyStock: "10", bom: [["M00022", "0.6", "10"]] },
  { code: "P00022", name: "エアチャック爪(加工品)", category: "SEMI_FINISHED", drawingNumber: "AT-2004", revision: "A", standardCost: "780", standardPrice: "0", leadTimeDays: "6", safetyStock: "30", bom: [["M00009", "0.25", "10"]] },
  { code: "P00023", name: "軸受ハウジング(加工品)", category: "SEMI_FINISHED", drawingNumber: "AT-2005", revision: "C", standardCost: "1550", standardPrice: "0", leadTimeDays: "6", safetyStock: "20", bom: [["M00003", "0.05", "5"]] },
  { code: "P00024", name: "位置決めピン φ22(加工品)", category: "SEMI_FINISHED", drawingNumber: "AT-2006", revision: "A", standardCost: "520", standardPrice: "0", leadTimeDays: "5", safetyStock: "40", bom: [["M00004", "0.062", "5"]] },
  { code: "P00025", name: "ワーク固定治具 4連", category: "JIG", drawingNumber: "AT-3001", revision: "A", customer: "C0008", standardCost: "14800", standardPrice: "21500", leadTimeDays: "20", bom: [["M00008", "5.5", "10"], ["M00007", "0.3", "5"], ["P00024", "4", "0"], ["M00032", "8", "0"]] },
  { code: "P00026", name: "シャフト振れ測定治具", category: "JIG", drawingNumber: "AT-3002", revision: "B", customer: "C0001", standardCost: "16500", standardPrice: "24000", leadTimeDays: "20", bom: [["M00022", "3.2", "10"], ["M00020", "0.12", "5"], ["M00028", "0.2", "10"], ["P00023", "2", "0"], ["M00035", "4", "0"], ["M00032", "12", "0"]] },
  { code: "P00027", name: "軸受圧入治具", category: "JIG", drawingNumber: "AT-3003", revision: "A", customer: "C0008", standardCost: "11200", standardPrice: "16500", leadTimeDays: "18", bom: [["M00010", "1.2", "10"], ["M00001", "0.15", "5"], ["M00026", "0.1", "10"], ["M00027", "0.06", "5"], ["M00037", "2", "0"], ["M00033", "2", "0"]] },
  { code: "P00028", name: "リニアスライダーユニット LS-180", category: "UNIT", drawingNumber: "AT-4001", revision: "B", standardCost: "13800", standardPrice: "19800", leadTimeDays: "15", safetyStock: "5", bom: [["P00019", "1", "0"], ["P00020", "1", "0"], ["P00001", "2", "0"], ["M00017", "0.15", "10"], ["M00030", "0.05", "10"], ["M00034", "4", "0"], ["M00032", "8", "0"], ["M00040", "1", "0"]] },
  { code: "P00029", name: "エアチャックユニット AC-40", category: "UNIT", drawingNumber: "AT-4002", revision: "A", standardCost: "8200", standardPrice: "12400", leadTimeDays: "15", safetyStock: "5", bom: [["P00021", "1", "0"], ["P00022", "3", "0"], ["M00012", "0.06", "5"], ["M00018", "0.05", "5"], ["M00037", "3", "0"], ["M00036", "2", "0"], ["M00031", "6", "0"], ["M00040", "1", "0"]] },
  { code: "P00030", name: "ローラー軸受ユニット BU-20", category: "UNIT", drawingNumber: "AT-4003", revision: "C", customer: "C0006", standardCost: "6300", standardPrice: "9200", leadTimeDays: "12", safetyStock: "10", bom: [["P00023", "1", "0"], ["P00010", "1", "0"], ["M00035", "2", "0"], ["M00036", "1", "0"], ["M00031", "4", "0"], ["M00040", "1", "0"]] },
];
