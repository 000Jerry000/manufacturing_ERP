# データベース

PostgreSQL 17 で動作を確認しています。スキーマの定義は `prisma/schema.prisma`、変更履歴は `prisma/migrations` にあります。

## 設計方針

- 主キーは UUIDv7 です。作成順に並ぶため、索引の効率を保てます。
- テーブル名と列名は snake_case、日時は `timestamptz` です。
- ほかのデータから参照されている行は削除できません(外部キーの `RESTRICT`)。使わなくなったマスタは停止、利用者は利用停止、社員は退職処理で無効にします。
- データベースのタイムゾーンは UTC です。マイグレーションで設定するため、接続先を変えるときに手で設定する必要はありません。理由は[アーキテクチャ](architecture.md#日付とキャッシュ)にあります。
- 伝票を削除しても、明細や実績は一緒に消えません。連動して削除(`CASCADE`)するのは、利用者のセッション、製品の部品構成のように、親がなければ意味を持たないものだけです。
- 登録日時(`created_at`)と更新日時(`updated_at`)を持ちます。追記だけの表(台帳、売上、請求の明細など)には、更新日時がありません。`products` と `materials` の日時は、1 対 1 の `items` にあります。
- 確定した内容は、あとでマスタを変えても変わりません。請求には得意先・自社・振込先・明細を、指示書には部品構成と工程の版を、完成した製造には実際原価と標準原価を、作業実績には作業日の部署と時間単価を、検査には判定に使った検査基準の版を残します。
- 監査ログは対象の名称も保存するため、対象を削除したあとも内容を確認できます。
- 業務データの更新と監査ログの記録は、同じトランザクションで行います。
- アプリケーションの不具合があっても守るべき条件は、DB の制約でも保証します。

## 主なテーブルの関係

取引のつながりを示すため、マスタ(得意先、仕入先、品目)への参照は省いています。

### 販売から入金まで

```mermaid
erDiagram
  quotations ||--|{ quotation_lines : "明細"
  quotation_lines ||--o{ quotation_processes : "計算した工程"
  quotation_lines ||--o{ sales_order_lines : "引き継いだ明細"
  quotations ||--o{ sales_orders : "受注"
  sales_orders ||--|{ sales_order_lines : "明細"
  sales_orders ||--o{ shipments : "出荷"
  shipments ||--|{ shipment_lines : "明細"
  sales_order_lines ||--o{ shipment_lines : "出荷した分"
  shipments ||--o{ sales : "計上・返品・値引"
  sales ||--|{ sale_lines : "明細"
  sales ||--o{ invoice_sales : "請求に含める"
  invoices ||--|{ invoice_sales : "含めた売上"
  invoices ||--|{ invoice_lines : "発行時の明細"
  invoices ||--|{ invoice_taxes : "税率ごとの消費税"
  sale_lines ||--o{ invoice_lines : "元の売上"
  invoices ||--o{ payment_allocations : "消込"
  payments ||--o{ payment_allocations : "消込"
  invoices ||--o{ receivable_entries : "売掛金の増加"
  payments ||--o{ receivable_entries : "売掛金の減少"
```

### 生産、購買、在庫

```mermaid
erDiagram
  sales_order_lines ||--o{ production_orders : "受注生産"
  boms ||--o{ production_orders : "計画に使った版"
  routings ||--o{ production_orders : "計画に使った版"
  production_orders ||--o{ production_costs : "確定した原価"
  production_orders ||--o{ production_order_materials : "部材"
  production_orders ||--|{ production_order_operations : "工程"
  production_order_operations ||--o{ work_logs : "作業実績"
  production_order_operations ||--o{ purchase_order_lines : "外注"
  production_order_operations ||--o{ inspections : "工程内検査"
  production_orders ||--o{ inspections : "最終検査"
  production_orders ||--o{ purchase_requests : "足りない部材"
  production_orders ||--o{ purchase_orders : "この製造のための材料"
  purchase_requests ||--|{ purchase_request_lines : "明細"
  purchase_request_lines ||--o{ purchase_order_lines : "発注した分"
  purchase_orders ||--|{ purchase_order_lines : "明細"
  purchase_orders ||--o{ goods_receipts : "入荷"
  goods_receipts ||--|{ goods_receipt_lines : "明細"
  purchase_order_lines ||--o{ goods_receipt_lines : "入荷した分"
  goods_receipts ||--o{ purchase_returns : "受入後の返品"
  purchase_returns ||--|{ purchase_return_lines : "明細"
  goods_receipt_lines ||--o{ purchase_return_lines : "返した分"
  purchase_return_lines ||--o{ stock_movements : "出庫"
  goods_receipt_lines ||--o{ inspections : "受入検査"
  goods_receipt_lines ||--o{ stock_movements : "入庫"
  production_orders ||--o{ stock_movements : "部材の出庫と完成品の入庫"
  inspections ||--o{ stock_movements : "合格・不合格の反映"
  shipment_lines ||--o{ stock_movements : "出庫"
  production_orders ||--o| lots : "完成したロット"
  lots ||--o{ stock_movements : "ロットの入出庫"
```

### 原価の単価、品質、勤怠

```mermaid
erDiagram
  processes ||--o{ process_rates : "適用日ごとの単価"
  employees ||--o{ employee_rates : "適用日ごとの単価"
  departments ||--o{ work_logs : "作業したときの部署"
  defect_categories ||--o{ work_logs : "不良の分類"
  defect_categories ||--o{ inspection_defects : "不良の分類"
  inspection_standards ||--|{ inspection_standard_items : "検査項目"
  inspection_standards ||--o{ inspections : "判定に使った版"
  inspections ||--o{ inspection_measurements : "測定"
  inspections ||--o{ inspection_defects : "不合格の内訳"
  inspections ||--o{ defect_reports : "見つけた不適合"
  work_logs ||--o{ defect_reports : "見つけた不適合"
  defect_reports ||--o{ corrective_actions : "対策"
  work_patterns ||--o{ employees : "いつもの勤務"
  employees ||--o{ employee_shifts : "日ごとの予定"
  work_patterns ||--o{ employee_shifts : "勤務パターン"
  employees ||--o{ attendance_records : "日ごとの勤怠"
  attendance_records ||--o{ attendance_breaks : "休憩の打刻"
  employees ||--o{ attendance_corrections : "修正"
  employees ||--o{ attendance_months : "月ごとの承認"
  employees ||--o{ leave_grants : "有給休暇の付与"
  employees ||--o{ leave_requests : "休暇の申請"
  leave_requests ||--o{ attendance_records : "承認して登録した日"
```

## テーブル(共通基盤)

| テーブル | 内容 |
|---|---|
| `users` | 利用者。メールアドレスがログイン ID を兼ねる |
| `accounts` | 認証手段。パスワードのハッシュ値を保持する |
| `sessions` | ログイン中のセッション |
| `verifications` | Better Auth が使う確認用トークン |
| `rate_limits` | ログイン試行回数 |
| `roles` | ロール。はじめからある 9 種類(`is_system`)と、画面から追加したもの |
| `permissions` | 権限の一覧。`src/lib/permissions.ts` と同じ内容を、マイグレーションで登録する |
| `role_permissions` | ロールに付与した権限。`permissions` にある権限だけを付与できる |
| `user_roles` | 利用者とロールの対応(兼務可) |
| `audit_logs` | 監査ログ |
| `operation_requests` | 画面から届いた送信の番号と結果。同じ送信が 2 回届いても、1 回だけ処理するために使う。内容はハッシュだけを持ち、24 時間を過ぎた行は消す |
| `notifications` | 利用者ごとの通知。種類(`category`)を持つ。期限と在庫の警告は、同じ警告を重ねて送らないための目印(`dedupe_key`)を持つ |
| `notification_policies` | 通知の種類ごとの、会社全体の設定。使うかどうかと、各自が止められるかどうか |
| `notification_preferences` | 利用者ごとの通知の設定。変えていない種類の行はない |
| `company_settings` | 自社情報、分析やお知らせの基準と、業務の進め方(承認、在庫との連動、最終検査、勤怠の照合、メニューの並べ方) |

```
users ─┬─< sessions
       ├─< accounts
       ├─< user_roles >── roles ──< role_permissions >── permissions
       ├─< notifications
       ├─< notification_preferences
       ├─< operation_requests
       └─< audit_logs(操作者)
```

## テーブル(マスタ)

| テーブル | 内容 |
|---|---|
| `customers` | 得意先。締日と支払日、消費税の端数処理、売上計上基準(出荷・検収)、与信限度額 |
| `suppliers` | 仕入先。材料仕入、部品仕入、外注加工の区分と支払条件 |
| `items` | 品目。製品と材料に共通するコード、品名、単位、標準原価、安全在庫、日数 |
| `product_categories`、`material_categories` | 製品と材料の区分。最初の区分は、マイグレーションで登録する |
| `products` | 製品だけの項目。区分、図番、改訂、得意先、標準販売単価 |
| `materials` | 材料だけの項目。区分、材質、寸法、標準仕入先、発注単位、発注点 |
| `boms` | 部品構成の版。変更するたびに新しい版を作る。使用中の版は、適用開始日(`effective_from`)から決まる |
| `bom_lines` | 版ごとの部材。製品 1 単位あたりの数量とロス率 |
| `departments` | 部署 |
| `employees` | 社員。いつもの勤務パターンを持つ。`users.employee_id` でログインアカウントと 1 対 1 で対応する |
| `number_sequences` | 採番の現在値 |

```
customers ──< products ──1:1── items ──1:1── materials >── suppliers
    │             └──< boms ──< bom_lines >── items(部材)
    └── 営業担当 ──> employees >── departments
                        └──1:1── users
```

製品と材料を `items` にまとめているのは、在庫、部品構成、発注で同じように扱うためです。1 つの品目が製品と材料の両方になることは、種類を含む複合外部キーで防いでいます。

支払条件の日は 1〜28、または末日を表す 31 で保存します。

## テーブル(販売)

| テーブル | 内容 |
|---|---|
| `quotations`、`quotation_lines` | 見積と明細。明細の品目は、新規品の場合は空。登録時の標準原価も残す。値引率(`discount_rate`)は明細ごとに持つ。工程ごとに計算した明細は、1 個あたりの材料費と、管理費と利益の割合も持つ |
| `quotation_processes` | 見積の明細を計算した工程。社内の工程は段取り時間、加工時間、時間単価を、外注する工程は依頼先、単価、日数を持ち、計算した金額も残す。どちらの項目を使うかは、DB の制約でも保証する。見積の明細と一緒に削除する |
| `sales_orders`、`sales_order_lines` | 受注と明細。納期、出荷済数、値引率は明細ごとに持つ。受注は、登録したときの在庫との連動の設定(`links_inventory`)を、明細は元の見積の明細を持つ |

```
customers ─┬─< quotations ──< quotation_lines ──< quotation_processes >── processes
           └─< sales_orders ──< sales_order_lines >── items
                    └── quotations(見積から登録した場合)
```

## テーブル(出荷・売上・請求・入金)

| テーブル | 内容 |
|---|---|
| `shipments`、`shipment_lines` | 出荷と明細。売上の計上基準を写し、検収日を持つ |
| `sales`、`sale_lines` | 売上、追加請求(出荷によらない売上。`type = CHARGE`)、返品、値引、増額と、それぞれの取消。明細に、受注の単価と値引率を写す。代わりの品を出荷する返品は `reopens_order` を持ち、返品した数を受注残に戻す。追記だけで、更新も削除もしない |
| `invoices` | 請求。締めの請求か都度請求か(`billing_type`)を持つ。発行したときの得意先、自社、振込先の情報と、入金済の金額を持つ。締めの請求は、前回の請求額(`previous_billed`)と繰越金額を持ち、請求書に御入金額と今回御請求額を載せる |
| `invoice_lines`、`invoice_taxes` | 発行したときの明細と、税率ごとの対象額・消費税額。追記だけ |
| `invoice_sales` | 請求に含めた売上。請求を取り消すと `is_active` を外し、売上を未請求に戻す |
| `payments`、`payment_allocations` | 入金と、請求ごとに充てた金額 |
| `receivable_entries` | 売掛金の台帳。請求で増え、入金と振込手数料で減る。追記だけ |
| `monthly_closings` | 締めた月と、締めた人と日時。締めた月の日付では、入出庫、売上、請求、入金を登録も取消もできない |
| `prior_sales` | 導入前の売上と原価の、月ごとの合計。前年との比較だけに使い、ほかの伝票とは関係を持たない |

```
sales_orders ──< shipments ──< shipment_lines >── sales_order_lines
                     └──< sales ──< sale_lines
                            └──< invoice_sales >── invoices >── customers
                                                      └──< payment_allocations >── payments
receivable_entries ── invoices または payments
```

得意先ごとに、台帳の残高は「請求の未入金額の合計 − 未消込の入金」と一致します。結合テストでも一致を確認しています。

## テーブル(生産)

| テーブル | 内容 |
|---|---|
| `processes` | 工程マスタ。社内か外注か、1 日の能力。原価の時間単価は `process_rates` にあり、見積に使う時間単価(`quote_rate`)はここに持つ |
| `routings` | 工程順序の版。変更するたびに新しい版を作り、使用中の版は製品ごとに 1 つ |
| `routing_steps` | 版ごとの工程。段取り時間、加工時間、外注の単価と日数 |
| `calendar_days` | 土日以外の休業日と、土日の出勤日 |
| `production_orders` | 生産計画と指示書。1 つのテーブルで、状態によって区別する。計画に使った部品構成と工程の版(版を導入する前の計画では空)、担当部署、責任者も参照する。受注から直接作った指示書は `has_own_steps` が真で、工程の版を参照せず、自分だけの工程を持つ。受注のための製造では、在庫との連動(`links_inventory`)を受注から引き継ぐ |
| `production_order_materials` | 製造に使う部材と出庫済の数。計画時の部品構成を写す |
| `production_order_operations` | 指示書の工程。計画時の工程、標準時間、単価を写し、担当者、良品数と不良数、開始と終了の日時を持つ |
| `work_logs` | 作業実績。種類(`work_type`)は、段取り、加工、検査、手直し。開始と終了の日時、休憩時間、作業時間を持ち、計測中は `minutes` が空。作業したときの部署、標準時間、時間外の時間、時間単価、割増率、原価も残す |
| `production_costs` | 完成か中止のときに確定した実際原価と、そのときの標準原価。完成を取り消すと無効にし、もう一度完成すると新しい行を加える |
| `cost_policies` | 原価計算の基準。適用開始日ごとに、労務費の計算方法、時間外の割増率、製造間接費の配賦方法を持つ |
| `process_rates`、`employee_rates` | 工程と社員の時間単価。適用開始日ごとに 1 行 |

## テーブル(品質)

| テーブル | 内容 |
|---|---|
| `inspection_standards`、`inspection_standard_items` | 検査基準の版と検査項目。対象の品目と検査の種類、抜き取る数、許容する不良率、項目ごとの規格。使用中の版は対象ごとに 1 つ |
| `inspections` | 受入・工程内・最終の検査。種類に応じて、入荷明細、工程、指示書のどれかを参照する。判定(`result`)と、使った検査基準の版を残す。受入検査は、不合格にした数(`rejected_quantity`)と扱い(`disposition`: 返品して代替品、返品して値引き、廃棄)を持つ |
| `inspection_measurements`、`inspection_defects` | 測定の結果と、不合格の内訳 |
| `defect_categories` | 不良の分類。作業実績、検査、不適合で使う。最初の分類は、マイグレーションで登録する |
| `defect_reports` | 不適合の報告。発生元、不良の分類、原因、不適合品の扱い。検査か作業実績から報告した場合は、元の記録を参照する |
| `corrective_actions` | 不適合への対策。担当する人、期限、実施した内容、効果の確認 |

## テーブル(購買・在庫)

| テーブル | 内容 |
|---|---|
| `purchase_requests`、`purchase_request_lines` | 購買依頼と明細。見込みの単価、希望納期、希望の仕入先。発注したかどうかは、明細を参照する発注から求める。作成の方法(`source`)が指示書の不足のときは、元の指示書も参照する |
| `purchase_orders`、`purchase_order_lines` | 発注と明細。材料の発注では品目、外注では工程、購買依頼から作った発注では元の明細を参照する。指示書のために買う材料の発注は、その指示書を参照する。外注の発注は、支給品と加工の指示も持つ |
| `goods_receipts`、`goods_receipt_lines` | 入荷と明細。納品数、返品数、受け入れた数 |
| `purchase_returns`、`purchase_return_lines` | 受け入れたあとの、仕入先への返品。代替品を受け取るかどうかと、入荷したときの単価。受入検査の不合格から作った返品は、その検査を参照する |
| `warehouses` | 倉庫 |
| `storage_locations`、`item_locations` | 倉庫の中の棚番と、倉庫ごとに決めた品目の置き場 |
| `lots` | 製品と半製品のロット。製造日と、完成した指示書 |
| `stock_movements` | 入出庫の台帳。製品の行はロットを参照する |
| `stock_balances` | 品目と倉庫ごとの在庫数 |
| `lot_balances` | ロットと倉庫ごとの在庫数 |
| `item_stocks` | 品目ごとの在庫の合計と移動平均単価。入出庫のときにこの行をロックする |
| `stocktakes`、`stocktake_lines` | 棚卸と、品目(製品はロット)ごとの実棚数。実棚数を入力した時点の帳簿の数と、確定したときの評価単価も残す。差異は `stock_movements` から参照する |

```
sales_order_lines ──< production_orders ─┬─< production_order_materials >── items
                                         └─< production_order_operations >── processes
                                                     └──< purchase_order_lines(外注)
production_orders ──< purchase_requests ──< purchase_request_lines ──< purchase_order_lines
suppliers ──< purchase_orders ──< purchase_order_lines ──< goods_receipt_lines >── goods_receipts
                                                                  ├──< purchase_return_lines >── purchase_returns
                                                                  └──< stock_movements >── warehouses ──< storage_locations
```

`stock_balances`、`lot_balances`、`item_stocks` は、台帳の合計と常に一致します。トランザクションを確定するときに DB のトリガーが確認し、入出庫を記録せずに在庫数だけを変えた場合は、すべてを取り消します。

## テーブル(勤怠)

| テーブル | 内容 |
|---|---|
| `work_patterns` | 勤務パターン。始業、終業、休憩の時間 |
| `employee_shifts` | 社員の日ごとの勤務予定。登録した日だけ行があり、休みの日は勤務パターンが空 |
| `attendance_records` | 社員の 1 日分の勤怠。区分、出勤と退勤の時刻、休憩 |
| `attendance_breaks` | 打刻した休憩の開始と終了 |
| `attendance_corrections` | 勤怠の修正。修正前後の内容、理由、申請した人と承認した人 |
| `attendance_months` | 社員の 1 か月分の申請と承認。集計は、承認した時点の値を残す |
| `leave_requests` | 休暇の申請。承認すると、期間中の勤務する日に `attendance_records` を登録する |
| `leave_grants` | 有給休暇の付与。付与した日、使える最後の日、日数。残日数は、付与と取得から毎回計算する |

会社の所定の勤務時間と、残業や休憩の基準になる時間は `company_settings` にあります。

## 要件の名称との対応

要件にある 44 の項目は、次のテーブルで実現しています。

| 要件 | テーブル |
|---|---|
| Users、Roles、Permissions | `users`、`roles`、`permissions`(付与は `user_roles` と `role_permissions`) |
| Employees、Departments | `employees`、`departments` |
| Customers、Suppliers | `customers`、`suppliers` |
| Products、ProductCategories | `products` と `items`、`product_categories` |
| Materials、MaterialCategories | `materials` と `items`、`material_categories` |
| BillsOfMaterials、BOMItems | `boms`、`bom_lines` |
| Routings、RoutingProcesses | `routings`、`routing_steps` |
| Quotations、QuotationItems | `quotations`、`quotation_lines` |
| SalesOrders、SalesOrderItems | `sales_orders`、`sales_order_lines` |
| ProductionOrders、ProductionProcesses | `production_orders`、`production_order_operations` |
| WorkRecords | `work_logs` |
| PurchaseOrders、PurchaseOrderItems | `purchase_orders`、`purchase_order_lines` |
| GoodsReceipts、GoodsReceiptItems | `goods_receipts`、`goods_receipt_lines` |
| Inventory | `stock_balances`(倉庫ごと)と `item_stocks`(合計と評価単価) |
| InventoryTransactions | `stock_movements` |
| Stocktakes、StocktakeItems | `stocktakes`、`stocktake_lines` |
| Shipments、ShipmentItems | `shipments`、`shipment_lines` |
| Invoices、InvoiceItems | `invoices`、`invoice_lines` |
| Payments、PaymentAllocations | `payments`、`payment_allocations` |
| AttendanceRecords、LeaveRequests | `attendance_records`、`leave_requests` |
| QualityInspections、QualityInspectionItems | `inspections`、`inspection_measurements` と `inspection_defects` |
| ProductionCosts | `production_costs` |
| Notifications、AuditLogs | `notifications`、`audit_logs` |
| SystemSettings | `company_settings` |

購買と在庫の要件で加わった項目は、次のテーブルと計算で実現しています。

| 要件 | 実現の方法 |
|---|---|
| Purchase Requests | `purchase_requests`、`purchase_request_lines` |
| Purchase History | `goods_receipt_lines` と `purchase_return_lines` から毎回集計する |
| Supplier Performance | 入荷、検査、返品から毎回計算する。目標は `company_settings` |
| Rejected quantities | `goods_receipt_lines.rejected_quantity`、受入検査の不合格、`purchase_return_lines` |
| Storage location | `storage_locations`、`item_locations` |
| Reserved stock、Available stock | 指示書と受注から毎回計算する |
| Average purchase price | `item_stocks` の移動平均単価 |
| Production date、Lot number | `lots` |

作業時間、原価、勤怠、品質の要件で加わった項目は、次のテーブルと計算で実現しています。

| 要件 | 実現の方法 |
|---|---|
| Standard working hours、Overtime(作業) | `work_logs.standard_minutes`、`work_logs.overtime_minutes` |
| Work-hour summaries、Productivity、Labor cost | `work_logs` から毎回集計する |
| Labor rates、Overhead allocation methods | `process_rates`、`employee_rates`、`cost_policies` |
| Estimated cost、Actual cost、Cost variance | `production_orders` の見込み原価と、伝票から集計した実際原価を比べる |
| Historical cost records | `production_costs` と、適用開始日ごとの単価 |
| Break start、Break end | `attendance_breaks` |
| Late arrivals、Early departures、Overtime(勤怠) | 打刻と勤務予定から毎回計算し、承認した月は `attendance_months` に残す |
| Paid leave requests、Leave approvals | `leave_requests`、`leave_grants` |
| Attendance corrections | `attendance_corrections` |
| Employee schedules | `work_patterns`、`employee_shifts` |
| Inspection standards、Acceptance criteria | `inspection_standards`、`inspection_standard_items` |
| Inspection results、Pass/fail status | `inspection_measurements`、`inspections.result` |
| Defect categories、Defect reports、Corrective actions | `defect_categories`、`defect_reports`、`corrective_actions` |

帳票、分析、システム管理の要件で加わった項目は、次のテーブルと計算で実現しています。

| 要件 | 実現の方法 |
|---|---|
| 20 種類の帳票 | 集計用のテーブルは持たず、伝票と台帳から毎回集計する |
| Year-over-year comparisons | `sales` と、導入前の月は `prior_sales` |
| Inventory turnover | `stock_movements` から、月ごとの払出と月末の在庫金額を計算する |
| Role management、Permission management | `roles`、`role_permissions` |
| Master data management | 製品と材料の区分を含む各マスタのテーブル |
| System settings | `company_settings` |
| Notification settings | `notification_policies`、`notification_preferences` |
| Audit log viewer | `audit_logs`。業務の分類は列に持たず、対象の種類から決める |

論理削除は、状態を表す列で行います。マスタは `is_active`、社員は `retirement_date`、伝票は状態か `cancelled_at` です。

## Prisma スキーマ外の制約

次の制約は Prisma のスキーマでは表現できないため、マイグレーションの SQL に直接記述しています。

| 対象 | 内容 |
|---|---|
| `users.email` | 小文字のみ。大文字・小文字違いの重複登録を防ぐ |
| `company_settings` | 1 行のみ。期首月は 1〜12、登録番号は「T + 13 桁」(検査用の数字はアプリケーションで確かめる)、終業時刻は始業時刻より後、残業とする時間は 60〜1440 分、仕入先の評価の目標は 0〜100。分析とお知らせの基準は、項目ごとの範囲内。最終検査を省けるのは、受注の製造と在庫を連動させないときだけ |
| `roles` | コードは英大文字で始まり、英大文字、数字、下線だけ。コードの変更と、はじめからあるロールの削除をトリガーで拒否する |
| `notification_policies` | 会社全体で止めた種類を、止められない通知にはできない |
| `notifications` | 同じ警告の目印(`dedupe_key`)は、利用者ごとに 1 件まで(部分一意索引) |
| `prior_sales` | 月は、その月の初日で保存し、月ごとに 1 行。売上と原価は 0 以上 |
| `monthly_closings` | 月は、その月の初日で保存し、月ごとに 1 行 |
| `audit_logs` | 更新と削除をトリガーで拒否する |
| `customers`、`suppliers` | 締日と支払日は 1〜28 か 31、登録番号は「T + 13 桁」、与信限度額は 0 以上 |
| `items`、`products`、`materials` | 単価、原価、在庫数、日数は 0 以上、発注単位は 0 より大きい。`products` は製品、`materials` は材料の品目だけ |
| `boms`、`routings` | 指示書が参照する版は削除できない。`routings` の使用中の版は製品ごとに 1 つ(部分一意索引) |
| `bom_lines` | 数量は 0 より大きい、ロス率は 0 以上 100 未満、自分自身を部材にできない |
| `employees` | 退職日は入社日以降 |
| `quotations` | 有効期限は見積日以降 |
| `quotation_lines`、`sales_order_lines` | 数量は 0 より大きい、単価は 0 以上、税率は 0・8・10 のいずれか。見積の材料費と、管理費と利益の割合は 0 以上 |
| `quotation_processes` | 社内の工程は時間と時間単価だけを、外注する工程は外注単価と日数だけを持つ。依頼先を持てるのは外注する工程だけ。どの値も 0 以上 |
| 見積、受注、売上、請求の明細 | 値引率は 0 以上 100 以下 |
| `sales_order_lines` | 出荷済数は 0 以上で、受注数を超えない |
| `processes`、`routing_steps` | 時間、単価、日数は 0 以上、1 日の能力は 0 より大きい |
| `cost_policies`、`process_rates`、`employee_rates` | 単価は 0 以上(社員は 0 より大きい)、割増率は 0〜100。登録した内容の変更をトリガーで拒否する |
| `production_orders` と部材・工程 | 数量は 0 より大きい、終了日は開始日以降、出庫済・良品・不良の数は 0 以上 |
| `work_logs` | 時間、休憩、数量、単価、原価は 0 以上。終了は開始以降。時間外は作業時間を超えない。不良があれば分類が必要。計測中の作業は社員ごとに 1 件まで(部分一意索引) |
| `inspections` | 種類と対象の組み合わせが正しい。取消以外の最終検査は指示書ごとに 1 件まで、受入検査は入荷の明細ごとに 1 件まで(部分一意索引)。不合格の数と扱いは受入検査だけが持ち、数があるときだけ扱いを持つ |
| `inspection_standards`、`inspection_standard_items` | 工程を指定するのは工程内検査だけ。抜取のときだけ抜き取る数が必要で、最終検査は全数。下限は上限以下。版の番号は対象ごとに重複せず、使用中の版は対象ごとに 1 つ(一意索引) |
| `defect_reports`、`corrective_actions` | 数量は 0 より大きい。完了には原因と不適合品の扱いが必要。状態と、完了・実施・確認の日付が一致する |
| `purchase_order_lines` | 数量は 0 より大きい、入荷済数は 0 以上で発注数を超えない |
| `goods_receipt_lines` | 受け入れた数は、納品数から返品数を引いた数と等しい |
| `purchase_requests` | 指示書を参照するのは、指示書の不足から作った依頼だけで、その依頼では必ず参照する |
| `purchase_request_lines`、`purchase_return_lines` | 数量は 0 より大きい、単価は 0 以上 |
| `item_locations` | 棚番の倉庫と、置き場を決めた倉庫が一致する(複合外部キー) |
| `shipments`、`shipment_lines` | 検収日は検収基準の出荷だけ。数量は 0 より大きい |
| `sales`、`sale_lines` | 売上と追加請求は 0 以上、返品と値引は 0 以下(取消は反対)。出荷を参照しないのは追加請求だけ。返品と値引には元の売上が必要。受注残に戻すのは、取消でない返品だけ。更新と削除をトリガーで拒否する |
| `invoices` | 入金済の金額と前回の請求額は 0 以上で、入金済の金額は請求額を超えない。取消以外の締めの請求は、得意先と締日ごとに 1 件まで(部分一意索引)。都度請求は、請求日と締日が同じで、前回までの未入金を持たない。入金済の金額と取消の情報のほかは変更できず、削除もできない(トリガー) |
| `invoice_lines`、`invoice_taxes` | 更新と削除をトリガーで拒否する |
| `production_costs` | 合計は費目の合計と等しい。有効な行は指示書ごとに 1 件まで(部分一意索引)。取消は 1 回だけで、金額の変更と削除はトリガーで拒否する |
| `invoice_sales` | 1 つの売上を、有効な 2 つの請求に含めない(部分一意索引) |
| `payments`、`payment_allocations` | 入金額と消込額は 0 より大きい。消込の合計は、入金額と振込手数料の合計を超えない |
| `receivable_entries` | 種類に応じて請求か入金を参照する。更新と削除をトリガーで拒否する |
| `stock_balances`、`item_stocks` | 在庫数は 0 以上。確定するときに、`stock_movements` の合計と一致することを確認する(遅延制約トリガー) |
| `lot_balances` | 在庫数は 0 以上。確定するときに、ロットごとの `stock_movements` の合計と一致することを確認する(遅延制約トリガー) |
| `stock_movements` | 数量は 0 以外。製品にはロットが必要で、材料には付けられない(トリガー)。更新と削除をトリガーで拒否する |
| `stocktakes`、`stocktake_lines` | 進行中の棚卸は倉庫ごとに 1 件まで、ロットのない行は品目ごとに 1 行まで(部分一意索引)。帳簿の数と実棚数は 0 以上 |
| `attendance_records` | 休暇と欠勤には時刻がなく、出勤には出勤時刻が必要。退勤は出勤以降で 24 時間以内。休憩は 0〜480 分 |
| `attendance_breaks` | 終了は開始以降。終わっていない休憩は 1 日の記録に 1 つまで(部分一意索引) |
| `attendance_corrections` | 理由が必要。承認待ちの修正は、社員と日ごとに 1 件まで(部分一意索引) |
| `attendance_months` | 月は、その月の初日で保存する |
| `work_patterns` | 時刻は「HH:MM」で、始業と終業は別の時刻。休憩は 0〜480 分 |
| `leave_grants` | 日数は 0 より大きい、使える最後の日は付与した日より後。同じ社員に、同じ日の付与は 1 件まで |
| `leave_requests` | 終了日は開始日以降、日数は 0 より大きい。半日の休暇は 1 日だけで 0.5 日 |

監査ログのトリガーは、アプリケーションからの誤操作や改ざんを防ぐものです。DB の管理者権限を持つ利用者による操作までは防げません。
