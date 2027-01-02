# BOLD 軽音 メンバーサイト

BOLD 大阪軽音部のメンバー専用サイト。日程調整・練習・ライブ・活動報告・メンバー管理を行う。
本ファイルは AI コーディングエージェント向けの地図である。詳細は各ルールファイルを正とし、ここには重複して書かない。

## 技術スタック

- Next.js 16 (App Router) + React 19 + TypeScript 5、スタイルは Tailwind CSS v4
- 認証は NextAuth v5（Google OAuth とメール+パスワード、JWT セッション）
- データベースは PostgreSQL（本番は Supabase）+ Prisma 5
- 画像は Supabase Storage、動画は Cloudflare R2（つないでいれば YouTube の限定公開）、メールは Resend
- テストは Jest（単体・結合）と Playwright（E2E）
- デプロイは Vercel（`main` ブランチが本番）

## ディレクトリ構成

- `src/app/` — ルーティング。`page.tsx`（画面）と `api/**/route.ts`（API の受け口）
- `src/features/` — 機能ごとのコード。新規コードの置き場所（既存コードは段階的に移す）
- `src/components/` — 機能横断の UI 部品
- `src/lib/` — 機能横断の基盤（auth / session / authorize / roles / prisma / wallclock / notifications / push / reminders / image-storage / video-storage / logging）
- `prisma/` — スキーマとマイグレーション
- `e2e/` — Playwright の E2E テスト。単体・結合テストは対象ファイルの隣の `__tests__/`
- `docs/rules/` — 開発ルール。作業前に下表の該当ファイルを読むこと
- `docs/requirements/` — 要件定義（いまの動き）。`docs/adr/` — 大きな決定と理由の記録。`.claude/plans/` — 作業中のプランドキュメント。`docs/release/` — 本番への適用手順

## 主要コマンド

- `npm run dev` — 開発サーバー
- `npm run lint` / `npx tsc --noEmit` — リント / 型チェック
- `npm run dev:storage` / `npm run dev:ai` / `npm run dev:seed` — 写真・動画の保存先と YouTube・曲の検索・スタジオの空き・通知の配信元の代役 / AI の代役 / 初期データの投入（どれもローカル専用）
- `npm run test:unit` — Jest を1回実行（カバレッジ付き）。`npm test` は watch モードなので使わない
- `npm run test:integration` — 結合テスト（ローカル DB 必須。対象だけなら後ろに ` -- <テストファイルのパス>`）
- `npx jest <テストファイルのパス>` — 単体テストの対象だけを実行
- `npm run test:e2e` — Playwright（ローカル DB 必須。`docs/rules/testing.md` を先に読む）
- `npm run build` — ビルド

## 開発の進め方

機能追加・バグ修正・リファクタリングは `docs/development-flow.md` の 8 ステップで進める。
プランドキュメントの無い実装を始めない（1〜2行の自明な修正と、PR のレビューで出た指摘の直しを除く）。
大きな決定をしたら `docs/adr/` に1枚残す（目安は `docs/adr/README.md`）。プランは作っている間だけ置き、PR を出すときに消す（手順は `docs/development-flow.md` の「文書の分け方」）。

## 開発ルールの適用

ファイルを読む・変更する・レビューするときは、対象パスに一致するルールを先に読む。
複数一致した場合はすべて適用する。

| 対象 | 必ず読むルール |
| --- | --- |
| `src/**` | `docs/rules/architecture.md`、`docs/rules/coding-style.md`、`docs/rules/logging.md` |
| `e2e/**`、`**/__tests__/**`、`jest.*`、`playwright.config.*`、テストの追加・変更 | `docs/rules/testing.md` |
| `prisma/**`、`scripts/**`、DB に接続するコマンドの実行 | `docs/rules/database.md` |
| `e2e/**`、`scripts/**` | `docs/rules/coding-style.md` |
| 動きや作りを変えるとき（不具合の直しも） | `docs/adr/README.md` の一覧と、関係する1枚 |
| ブランチを切る・コミットする・プルリクエストを出すとき | `CONTRIBUTING.md` の「作業の流れ」 |
| プルリクエスト前・レビュー実行時 | `docs/rules/review.md` |

- ルール・ADR・仕様書（要件定義・プラン）が矛盾した場合は、推測で進めず作業を止めて矛盾を報告する

## 本番データの保護（最優先）

- 本番のデータベース・ストレージに接続するコマンドを、エージェントは実行しない。本番への適用は人間が行う
- DB に書き込むコマンド（`prisma db push`、`prisma migrate *`、`scripts/*`、E2E テスト）は、接続先が `localhost` であることを確認してから実行する
- スキーマ変更は追加のみ（テーブル追加・NULL 許容列の追加）。削除・リネーム・型変更は人間の承認なしに行わない

詳細は `docs/rules/database.md`。
