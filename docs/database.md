# データベース

PostgreSQL 17 で動作を確認しています。スキーマの定義は `prisma/schema.prisma`、変更履歴は `prisma/migrations` にあります。

## 設計方針

- 主キーは UUIDv7 です。作成順に並ぶため、索引の効率を保てます。
- テーブル名と列名は snake_case、日時は `timestamptz` です。
- 監査ログから参照されるデータは物理削除しません。利用者は「利用停止」で無効にします。
- 業務データの更新と監査ログの記録は、同じトランザクションで行います。
- アプリケーションの不具合があっても守るべき条件は、DB の制約でも保証します。

## テーブル(フェーズ 0)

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

## Prisma スキーマ外の制約

次の制約は Prisma のスキーマでは表現できないため、マイグレーションの SQL に直接記述しています。

| 対象 | 内容 |
|---|---|
| `users.email` | 小文字のみ。大文字・小文字違いの重複登録を防ぐ |
| `company_settings` | 1 行のみ。期首月は 1〜12、登録番号は「T + 13 桁」 |
| `audit_logs` | 更新と削除をトリガーで拒否する |

監査ログのトリガーは、アプリケーションからの誤操作や改ざんを防ぐものです。DB の管理者権限を持つ利用者による操作までは防げません。
