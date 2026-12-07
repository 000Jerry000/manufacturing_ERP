# Manufacturing ERP Pro

受注生産型の製造業を想定した基幹システムのデモです。見積・受注から生産、購買、在庫、出荷、請求、入金までを一つのデータベースでつなぐことを目指し、段階的に開発しています。

> 会社名・人物・取引データはすべて架空のものです。特定の市販製品のソースコードや画面デザインは使用していません。

## 開発状況

| フェーズ | 内容 | 状況 |
|---|---|---|
| 0 | 共通基盤: ログイン、ロール・権限、利用者、自社情報、監査ログ、通知、横断検索 | 完了 |
| 1 | マスタ: 得意先、仕入先、製品(部品構成を含む)、材料、社員・部署 | 完了 |
| 2 | 見積、受注: 承認、見積から受注への変換、与信の確認、PDF・Excel 出力 | 完了 |
| 3 | 工程マスタ、生産計画、製造指示、発注(外注を含む)、入荷、在庫 | 完了 |
| 4 | 部材の出庫、工程、作業実績、品質検査(受入・工程内・最終)、製造原価 | 完了 |
| 5 | 出荷(納品書・受領書)、売上(出荷基準・検収基準、返品、値引)、締め請求、入金と消込、売掛金 | 完了 |
| 6 | 棚卸、勤怠(打刻、月次の承認)、経営分析(売上・受注・生産・購買・在庫・売掛金)、ダッシュボード | 完了 |
| 7 | デモデータ一式、通しの検証、デプロイ | 未着手 |

## セットアップ

必要なもの: Node.js 22.12 以上(動作確認は 26.13)。PostgreSQL や Docker のインストールは不要です。

```bash
npm install
cp .env.example .env      # BETTER_AUTH_SECRET と DEMO_USER_PASSWORD を設定
npm run db:start          # 開発用 PostgreSQL 17 を起動(127.0.0.1:5433)
npm run db:deploy         # マイグレーションを適用
npm run db:seed           # 初期データを登録(再実行すると、不足しているデータだけを補います)
npm run dev               # http://localhost:3000
```

- 開発用 PostgreSQL は npm パッケージ `embedded-postgres` に同梱のものです。データは `.local/postgres` に保存され、PC の再起動後は `npm run db:start` で再開します。停止は `npm run db:stop` です。
- 既存の PostgreSQL を使う場合は、`.env` の `DATABASE_URL` を変更し、`db:start` を省略してください。
- Linux x64 以外では、npm が `embedded-postgres` のインストールスクリプトの許可を求めることがあります。`npm install-scripts ls` で内容を確認してから許可してください。

## デモアカウント

パスワードは全員共通で、シード実行時の `DEMO_USER_PASSWORD` です。ログイン画面の「デモアカウント」からも選択できます。

| ロール | ログイン ID |
|---|---|
| システム管理者 | admin@arctech.example |
| 経営層 | management@arctech.example |
| 営業 | sales@arctech.example |
| 生産管理 | production@arctech.example |
| 製造作業者 | worker@arctech.example |
| 購買 | purchasing@arctech.example |
| 経理 | accounting@arctech.example |
| 倉庫 | warehouse@arctech.example |
| 人事 | hr@arctech.example |

ロールによって見える項目も変わります。たとえば製造作業者と倉庫は製品や材料を参照できますが、単価と原価は画面にも CSV にも出ません。

## 検証

```bash
npm run typecheck   # 型チェック
npm run lint        # ESLint
npm test            # 単体・結合テスト(erp_test データベースを作り直して実行)
npm run test:e2e    # 画面テスト(本番ビルドを erp_e2e データベースで起動。Google Chrome が必要)
```

テストは専用のデータベースを使うため、開発用のデータ(`erp_dev`)には影響しません。`npm run db:start` で PostgreSQL を起動してから実行してください。

## ドキュメント

- [アーキテクチャ](docs/architecture.md): 構成、権限と監査の仕組み、モジュールの追加手順
- [データベース](docs/database.md): テーブル、制約、設計方針
