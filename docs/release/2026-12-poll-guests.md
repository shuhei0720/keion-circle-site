# 日程調整にログインなしで答える機能の、本番への入れ方

こう決めた理由: [ADR 0009](../adr/0009-poll-without-login.md)

## 1. データベース（マージの前）

`prisma/sql/2026-12-poll-guests.sql` を Supabase の SQL Editor で流す。日程調整の表に列を1つ、表を2つ足すだけで、いまある値は変えない。何度流しても結果は同じ。
流す前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確かめる。

流す前の確認:

```sql
SELECT relname FROM pg_class WHERE relname IN ('PollGuest', 'PollGuestAnswer');
-- 0行（まだ無い）
SELECT (SELECT count(*) FROM "Poll") AS polls, (SELECT count(*) FROM "PollOption") AS options, (SELECT count(*) FROM "PollResponse") AS responses;
-- 控えておく
```

流したあとの確認（鍵の値は表示しない。知っている人は、日程調整を見て答えられる）:

```sql
SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('PollGuest', 'PollGuestAnswer') ORDER BY 1;
-- 2行。relrowsecurity は true
SELECT count(*) AS polls, count(DISTINCT "shareKey") AS keys, min(length("shareKey")) AS shortest FROM "Poll";
-- polls と keys が同じ数。shortest は 32
SELECT conname, confdeltype FROM pg_constraint WHERE contype = 'f' AND conrelid IN ('"PollGuest"'::regclass, '"PollGuestAnswer"'::regclass) ORDER BY 1;
-- 3行。confdeltype はどれも c
SELECT (SELECT count(*) FROM "Poll") AS polls, (SELECT count(*) FROM "PollOption") AS options, (SELECT count(*) FROM "PollResponse") AS responses;
-- 流す前と同じ
```

足す環境変数は無い。流さないままサイトを新しくすると、ログインした人のホーム・日程調整・予定のページが開けなくなり、催促のメールも止まる。必ず先に流す。

## 2. 確かめる

1. ログインしてホームと予定のページが開く
2. 日程調整のページで「案内文をコピー」を押すと、`/answer/` の付いた URL が入っている
3. その URL を、ログインしていないブラウザで開くと、日程の表と入力欄が出る

## 3. 元に戻す

サイトを前の版に戻す（Vercel の「Instant Rollback」）。列と表は残しておいて問題ない。前の版では、登録していない人の回答は画面に出ず、配った `/answer/` の URL は「見つかりません」になる。
