---
paths:
  - "prisma/**"
  - "scripts/**"
  - "src/lib/prisma.ts"
  - "src/features/**/*.repository.ts"
  - "e2e/global-setup.ts"
---

# 接続先の規律・マイグレーション規律・守備範囲

## 接続先の規律（本番データを守る）

本番 DB にはメンバーの個人情報と活動の記録が入っている。開発中の事故で壊さないことを最優先にする。

- 開発・テスト・エージェントの作業は、ローカルまたは CI の PostgreSQL にだけ接続する
- 本番の接続文字列を、ローカルの `.env*` やエージェントの実行環境に置かない
- 次のコマンドは、実行前に `DATABASE_URL` のホストを確認する。`localhost` / `127.0.0.1` 以外なら実行しない
  - `prisma db push`、`prisma migrate dev`、`prisma migrate reset`、`prisma db seed`
  - `node scripts/create-admin.js`、`npm run dev:seed`
  - `node scripts/iphone/site.js`（シミュレータの確認。見本の日程調整と練習を足す。『戻る所の試し』という題名の練習は消す）
  - `npm run guide:record`（中身を全部消して見本を入れる。撮影専用のデータベース `keion_guide` でしか動かない）
  - `node scripts/restore-backup.js`（バックアップからの復元。ローカル以外に対しては `--confirm-host` を付けないと止まる。本番への実行は人が行う）
  - `npm run test:e2e`、`npm run test:integration`
- `prisma migrate reset`、`prisma db push --accept-data-loss`、`--force-reset` は本番に対して決して実行しない
- 本番への適用（マイグレーション・手動 SQL・データ修正）は人間が行う。エージェントは手順を PR に書くところまでを担当する
- 本番の Storage（Supabase Storage・R2）のオブジェクトを開発中に削除・上書きしない。開発用のバケットを使う

## マイグレーション規律

- スキーマ変更は、`prisma/schema.prisma` の変更と、本番に適用する SQL（`prisma/sql/<日付>-<内容>.sql`）をセットでコミットする。
  SQL は `prisma migrate diff` で作り、何度流しても同じ結果になる形（`IF NOT EXISTS`）に整える。
  マイグレーションの履歴を取り直したあとは、`prisma migrate dev --name <内容>` で生成したファイルに切り替える（下の「既知の乖離」）
- 適用済みのマイグレーションファイルは編集しない。修正は新しいマイグレーションで行う。`prisma/sql/` の SQL のコメントだけは直してよい（`prisma/migrations/` は、コメントを変えても、Prisma が変更とみなす）
- 本番はロールバックせず、前進のみ（forward-only）で修正する。開発 DB だけはリセットしてよい
- 1回のリリースで許可する変更は追加だけにする
  - 許可：テーブルの追加、NULL 許容列の追加、DEFAULT 付き列の追加、インデックスの追加
  - 人間の承認が必要：列・テーブルの削除、リネーム、型変更、既存列の NOT NULL 化、既存データの書き換え
- 削除・リネームが必要なときは3段階に分ける（追加する → コードを切り替えてデータを移す → 古い方を消す）。
  古い方を消すのは、新しいコードが本番で安定して動いたのを確認した後の別リリースにする
  （デプロイ中は新旧のコードが同時に動く。旧コードが読む列を先に消すと障害になる）
- UNIQUE / NOT NULL などの制約を既存テーブルへ追加する前に、違反する行がないか読み取り専用の検査クエリで確認する
- 本番へ適用する前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確認する（`docs/dbrestore/README.md`）
- スキーマ変更を含むプランには「変更内容・追加のみかどうか・本番への適用手順・適用前後の確認クエリ」を必ず書く

## DBが守るもの／アプリが守るもの

| DB（制約で守る） | アプリ（コードで守る） |
| --- | --- |
| 一意性（UNIQUE） | 認可（誰がどの行を見られるか） |
| 参照整合（FK） | 業務フロー（ステータス遷移の順序） |
| 同時実行で破れる不変条件 | 外部サービスとの整合 |
| | 決まった値だけを入れる列（`status` など）の値 |

判断基準：「UI を通らない書き込み（バッチ・手動 SQL・バグ）でも絶対に壊れてはいけないか？」→ Yes なら DB 制約、No ならアプリに置く。

例：「1人が1つの候補日に回答できるのは1回」は同時実行で破れるので UNIQUE 制約で守る。「確定できるのは作成者と管理者だけ」は認可なのでアプリで守る。

CHECK 制約は付けない。手元と CI は `prisma db push` でデータベースを作るので、Prisma で書けない制約は本番だけに付いて、ずれてしまう。

## 既知の乖離（解消したらこの節から消す）

- `prisma/migrations/` が現行スキーマと一致していない。`0_init` は空で、`Post.videoUrls` や `User.emailNotifications` を追加するマイグレーションが無い（スキーマは手動 SQL や `db push` で育ってきた）。
  ベースラインを取り直すまで、本番で `prisma migrate deploy` を実行しない
- 本番 DB の実際の構造は、`schema.prisma` と完全には一致していない（2026-12-25 に本番を読んで確認）。動作に関わる差は `prisma/sql/2026-12-renewal.sql` で埋めた。残っている差は次のとおり
  - 本番だけにある：使っていないテーブル `Schedule`・`ScheduleResponse`、使っていない列 `EventParticipant.part`・`comment`、検索用の索引、いくつかの列の既定値
  - 本番のほうが厳しい：`Post.content` と `User.email` が NOT NULL（コードから NULL を書くと、本番だけで失敗する）
  - 本番のほうが緩い：`PostParticipant.status` が NULL を許す
- CI は `prisma db push` で DB を作っており、マイグレーションファイルを検証していない
