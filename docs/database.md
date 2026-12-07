# データベース

PostgreSQL 17 で動作を確認しています。スキーマの定義は `prisma/schema.prisma`、変更履歴は `prisma/migrations` にあります。

## 設計方針

- 主キーは UUIDv7 です。作成順に並ぶため、索引の効率を保てます。
- テーブル名と列名は snake_case、日時は `timestamptz` です。
- ほかのデータから参照されている行は削除できません(外部キーの `RESTRICT`)。使わなくなったマスタは停止、利用者は利用停止、社員は退職処理で無効にします。
- 監査ログは対象の名称も保存するため、対象を削除したあとも内容を確認できます。
- 業務データの更新と監査ログの記録は、同じトランザクションで行います。
- アプリケーションの不具合があっても守るべき条件は、DB の制約でも保証します。

## テーブル(共通基盤)

| テーブル | 内容 |
|---|---|
| `users` | 利用者。メールアドレスがログイン ID を兼ねる |
| `accounts` | 認証手段。パスワードのハッシュ値を保持する |
| `sessions` | ログイン中のセッション |
| `verifications` | Better Auth が使う確認用トークン |
| `rate_limits` | ログイン試行回数 |
| `roles` | ロール(9 種類) |
| `role_permissions` | ロールに付与した権限 |
| `user_roles` | 利用者とロールの対応(兼務可) |
| `audit_logs` | 監査ログ |
| `notifications` | 利用者ごとの通知 |
| `company_settings` | 自社情報 |

```
users ─┬─< sessions
       ├─< accounts
       ├─< user_roles >── roles ──< role_permissions
       ├─< notifications
       └─< audit_logs(操作者)
```

## テーブル(マスタ)

| テーブル | 内容 |
|---|---|
| `customers` | 得意先。締日と支払日、消費税の端数処理、売上計上基準(出荷・検収)、与信限度額 |
| `suppliers` | 仕入先。材料仕入、部品仕入、外注加工の区分と支払条件 |
| `items` | 品目。製品と材料に共通するコード、品名、単位、標準原価、安全在庫、日数 |
| `products` | 製品だけの項目。図番、改訂、得意先、標準販売単価 |
| `materials` | 材料だけの項目。材質、寸法、標準仕入先、発注単位 |
| `bom_lines` | 部品構成。製品 1 単位あたりの部材の数量とロス率 |
| `departments` | 部署 |
| `employees` | 社員。`users.employee_id` でログインアカウントと 1 対 1 で対応する |
| `number_sequences` | 採番の現在値 |

```
customers ──< products ──1:1── items ──1:1── materials >── suppliers
    │             └──< bom_lines >──┘
    └── 営業担当 ──> employees >── departments
                        └──1:1── users
```

製品と材料を `items` にまとめているのは、在庫、部品構成、発注で同じように扱うためです。1 つの品目が製品と材料の両方になることは、種類を含む複合外部キーで防いでいます。

支払条件の日は 1〜28、または末日を表す 31 で保存します。

## テーブル(販売)

| テーブル | 内容 |
|---|---|
| `quotations`、`quotation_lines` | 見積と明細。明細の品目は、新規品の場合は空。登録時の標準原価も残す |
| `sales_orders`、`sales_order_lines` | 受注と明細。納期と出荷済数は明細ごとに持つ |

```
customers ─┬─< quotations ──< quotation_lines >── items
           └─< sales_orders ──< sales_order_lines >── items
                    └── quotations(見積から登録した場合)
```

## Prisma スキーマ外の制約

次の制約は Prisma のスキーマでは表現できないため、マイグレーションの SQL に直接記述しています。

| 対象 | 内容 |
|---|---|
| `users.email` | 小文字のみ。大文字・小文字違いの重複登録を防ぐ |
| `company_settings` | 1 行のみ。期首月は 1〜12、登録番号は「T + 13 桁」 |
| `audit_logs` | 更新と削除をトリガーで拒否する |
| `customers`、`suppliers` | 締日と支払日は 1〜28 か 31、登録番号は「T + 13 桁」、与信限度額は 0 以上 |
| `items`、`products`、`materials` | 単価、原価、在庫数、日数は 0 以上、発注単位は 0 より大きい。`products` は製品、`materials` は材料の品目だけ |
| `bom_lines` | 数量は 0 より大きい、ロス率は 0 以上 100 未満、自分自身を部材にできない |
| `employees` | 退職日は入社日以降 |
| `quotations` | 有効期限は見積日以降 |
| `quotation_lines`、`sales_order_lines` | 数量は 0 より大きい、単価は 0 以上、税率は 0・8・10 のいずれか |
| `sales_order_lines` | 出荷済数は 0 以上で、受注数を超えない |

監査ログのトリガーは、アプリケーションからの誤操作や改ざんを防ぐものです。DB の管理者権限を持つ利用者による操作までは防げません。
