# プラン: サイトのリニューアル

状態: 実装中 | 元資料: docs/requirements/2026-12-renewal.md

方針は依頼者が承認済み（「全部おすすめで」「昔のブログのようなデザイン」「運用を楽に」）。
依頼者の指示で人間レビューを挟まず通しで実装するため、各段階の終わりに観点別レビューを回し、判断した点はこのファイルに残す。

## 1. 概要

日程調整 → 予定の自動作成 → 報告の下書き、を1本につなぐ。画面をすべて作り直し、サーバー側で描画する軽い構成にする。
保存した動画の再生が遅い問題を、読み込み方の変更とアップロード時の自動変換で直す。

## 2. 背景

要件定義の 4 章（実測した問題）と 5 章（機能要件）に対応する。受け入れの基準は要件定義の各シナリオと 5.4 の目標値。

## 3. 詳細設計

### 3.1 構成

```
src/lib/            wallclock（日時）, logging, session（ログイン中の利用者）, roles, errors, storage
src/components/     SiteFrame（全体の枠）, RichText（本文）, LazyVideo, LiteYouTube, PhotoGrid, フォーム部品
src/features/polls/      日程調整
src/features/schedule/   予定（活動スケジュール + イベントを1つの読み取りモデルで扱う）
src/features/posts/      活動報告
src/features/media/      写真・動画のアップロードと変換
src/features/members/    メンバー・プロフィール
src/features/home/       ホームの「やること」
```

各機能は `*.logic.ts`（純粋関数）/ `*.repository.ts`（Prisma）/ `*.service.ts`（認可と手順）/ `*.actions.ts`（受け口）/ `components/` に分ける。

### 3.2 判断済みの論点

- **Server Actions を導入する**。画面はサーバーで描画し、更新はフォーム + Server Action で受ける。JavaScript が少なくて済み、スマホで速い。
  置き場所は `src/features/<機能名>/<機能名>.actions.ts`。やることは route.ts と同じ4つ（セッション取得・入力の検証・service を1つ呼ぶ・結果を返す）。
  `route.ts` を使うのは、外部から URL で呼ばれるもの（NextAuth、メール確認リンク、アップロード用 URL の発行、YouTube 検索）だけ。
- **認可は service で行う**。service の関数は第1引数に操作する人（`Actor = { id, role }`）を受け取り、許されない操作は `ForbiddenError` を投げる。画面でボタンを隠すのは見た目だけ。
- **旧画面は残さず置き換える**。提案時は「旧画面を残す」としたが、デザインを一新するため二重管理になる。切り戻しは Vercel のデプロイを戻す方法で行い、
  データベースの変更を追加のみにして旧コードが動く状態を保つ。旧 API（`/api/posts` など）は未ログインでメールアドレスを返すため削除する。
- **日時の規約**。`ActivitySchedule.date` / `Event.date` / `PollOption.startsAt` / `Poll.deadline` は「日本時刻の数字を UTC として保存」（既存データと同じ）。
  変換はすべて `src/lib/wallclock.ts` を通す。`createdAt` などは本来の時刻で、表示時に Asia/Tokyo へ変換する。
- **出欠は既存テーブルに status 列を足す**（`yes` / `maybe` / `no`、既定値 `yes`）。既存の行は「参加」のまま。
  旧コードは行があれば参加とみなすため、切り戻した場合は「未定・不参加」の人も参加者に見える（データは失われない）。別テーブルに分ける案は読み書きが二重になるため採らない。
- **下書きは `Post.status`**（`draft` / `published`、既定値 `published`）。下書きを公開するときに `createdAt` を公開時刻へ更新する。
  開催後の下書きは、保存するまでは予定の内容からその場で組み立てる（定期実行が不要で、出欠の変更が常に反映される）。
- **動画**。`VideoAsset` テーブル（URL ごとの静止画・縦横・長さ・再生用 URL）を追加。新規アップロードは端末上で 720p・2.5Mbps の MP4 に変換（mediabunny、音声はコピー）。
  変換に失敗・非対応・音声が落ちる場合は元のファイルをそのまま上げる。既存の動画は `scripts/optimize-videos.js`（人が実行）で軽量版を追加する。
- **写真**。新規は端末上で長辺 2048px の JPEG に縮小。表示は `next/image` で枠に合った大きさを配る（既存の原寸写真にも効く）。
- **本文**。プレーンテキストとして描画する（改行を保つ、URL を自動でリンク、`# ` で始まる行は見出し）。HTML タグは除去する。
- **チェック制約は付けない**。`status` などの値域はアプリで検証する（CI が `db push` でデータベースを作るため、Prisma で表せない制約は環境ごとにずれる）。

### 3.3 データベースの変更: あり（追加のみ）

| 対象 | 変更 |
| --- | --- |
| `Poll` / `PollOption` / `PollResponse` / `PollAnswer` | テーブル追加 |
| `VideoAsset` | テーブル追加 |
| `ActivityParticipant.status` / `EventParticipant.status` | 列追加（TEXT NOT NULL DEFAULT 'yes'） |
| `Post.status` | 列追加（TEXT NOT NULL DEFAULT 'published'） |

- 削除・リネーム・型変更・既存列の NOT NULL 化・既存データの書き換えは含まない
- 適用する SQL: `prisma/sql/2026-12-renewal.sql`（何度流しても同じ結果になる書き方）
- 本番への適用手順と確認クエリ: `docs/release/2026-12-renewal.md`
- 順序: バックアップ → SQL を適用（旧アプリはそのまま動く）→ 新アプリをデプロイ

### 3.4 画面と URL

| URL | 内容 |
| --- | --- |
| `/` | ホーム |
| `/posts`、`/posts/[id]`、`/posts/new`、`/posts/[id]/edit` | 活動報告 |
| `/schedule` | 予定の一覧（`/activity-schedules`・`/events` から転送） |
| `/activity-schedules/[id]`、`/events/[id]`、各 `new`・`edit`・`report` | 予定の個別・作成・編集・報告 |
| `/polls`、`/polls/new`、`/polls/[id]`、`/polls/[id]/edit`、`/polls/[id]/decide` | 日程調整 |
| `/users`、`/users/[id]`、`/profile` | メンバー |
| `/auth/*`、`/terms`、`/privacy` | 認証・規約 |

## 4. テスト影響範囲

- 既存の E2E（8ファイル）は、見た目のクラス名とアイコンのクラス名で要素を探しており、条件分岐で素通りするものが多い。新しい画面に合わせて書き直す
- `src/components/__tests__/` のうち、削除する部品（DashboardLayout・Footer・LoadingSpinner・NavigationLink・AvatarUpload）のテストは部品と一緒に置き換える
- `src/app/api/__tests__/posts.test.ts`（中身が `expect(true).toBe(true)`）は削除し、service の結合テストに置き換える
- `src/lib/__tests__/`（permissions・email・email-notifications・supabase）は対象の変更に合わせて更新する

## 5. 新規テストケース

単体（Jest）:

- wallclock: 入力文字列 ⇄ 保存値の往復 / 日本語の表記 / 「今日」「過ぎた」の判定が日本時刻の日付で切り替わる（23:59 と 0:00）/ カレンダー用の本来の時刻への変換
- poll.logic: ○△× の集計 / 最多候補（同数は早い日付）/ 未回答者 / 回答の検証（知らない候補・不正な値を拒否）/ 締切の判定 / 確定できる人
- poll.logic: 回答 → 出欠への変換（○→参加、△→未定、×→不参加、未回答は含めない）
- schedule.logic: これから・終わったの振り分け / 出欠の集計 / 報告待ちの判定 / 課題曲 JSON の読み取り（壊れた JSON・旧キー `guitar`）
- posts.logic: 下書きの組み立て（題名・日時・場所・参加者・課題曲）/ 月別の集計 / 抜粋
- RichText: URL のリンク化 / HTML タグの除去 / `javascript:` を無視 / 見出し行
- media.logic: 縮小後の大きさ / 変換するかどうかの判定 / YouTube ID の抽出（watch・youtu.be・shorts・live・embed）
- roles / session: 役割の判定

結合（Jest、ローカル DB）:

- polls: 作成 → 回答 → 回答の上書き → 確定で予定と出欠ができる / 作成者でも管理者でもない人の確定は拒否 / 確定済みへの回答は拒否 / 二重確定で予定が増えない
- schedule: 出欠の登録と変更 / メンバーによる作成は拒否 / 削除
- posts: 下書きは管理者以外に見えない / 公開で一覧に出る / 編集で YouTube の URL が消えない / 予定からの報告で参加者が引き継がれ、予定が「報告済み」になる
- members: 役割変更はサイト管理者のみ・自分は不可 / プロフィール取得にパスワードが含まれない

E2E（Playwright）:

- 未ログイン: ホームと活動報告は見える / 予定・日程調整・メンバーはログイン画面へ
- 日程調整の通し: メンバーが作成 → 別のメンバーが回答 → 管理者が確定 → 予定に出欠が入っている → 開催後に管理者が報告を公開
- 予定: メンバーが出欠を変える / 管理者が作成・編集・削除 / メンバーには作成の入口が無い
- 活動報告: 管理者が作成（写真つき）→ 個別ページ → いいね・コメント / メンバーは編集できない
- メンバー管理: サイト管理者が役割を変える / 管理者には操作が出ない
- 認証: ログイン・ログアウト・未確認ユーザーの拒否・登録・パスワード再設定
- スマホ幅で横にはみ出さない（主要ページ）

## 6. 実装順

1. 土台: 接続先ガード、ローカルのストレージ代役、wallclock、ロガー、session、スキーマ追加、結合テストの基盤
2. デザイン: 共通スタイルと全体の枠
3. 活動報告（一覧・個別・作成・編集、写真と動画）
4. 予定（一覧・個別・出欠・作成・編集）
5. 日程調整（作成・回答・結果・確定 → 予定）
6. 報告の下書き、ホーム
7. メンバー・プロフィール・認証画面
8. 旧コードの削除、E2E、観点別レビュー、通しの計測、本番適用の手順書

## 7. コミット前テスト実行

- `npm run lint` と `npx tsc --noEmit`
- `npm run test:unit` と `npm run test:integration`
- `npx playwright test --project=chromium`
- `npm run build`

## 8. スコープ外

要件定義の 7 章のとおり。加えて、マイグレーションのベースライン取り直し（本番の実構造を確認できないため）。
