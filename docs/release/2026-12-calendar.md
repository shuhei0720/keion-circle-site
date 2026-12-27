# 予定をカレンダーアプリに登録する機能の、本番への入れ方

プラン: `.claude/plans/023-calendar-feed.md`

## 1. データベース（マージの前）

`prisma/sql/2026-12-calendar.sql` を Supabase の SQL Editor で流す。表を1つ足すだけで、いまある表の中身は変えない。何度流しても結果は同じ。
流す前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確かめる。

流す前の確認:

```sql
SELECT relname FROM pg_class WHERE relname = 'CalendarFeed';
-- 0行（まだ無い）
SELECT count(*) FROM "User";
-- 控えておく
```

流したあとの確認:

```sql
SELECT relname, relrowsecurity FROM pg_class WHERE relname = 'CalendarFeed';
-- 1行。relrowsecurity = true
SELECT conname, confdeltype FROM pg_constraint WHERE conrelid = '"CalendarFeed"'::regclass ORDER BY conname;
-- CalendarFeed_pkey と CalendarFeed_userId_fkey（confdeltype = c）
SELECT count(*) FROM "CalendarFeed";
-- 0
SELECT count(*) FROM "User";
-- 流す前と同じ
```

足す環境変数は無い。表が無いままサイトを新しくすると、マイページが開けなくなる。必ず先に流す。

## 2. 確かめる

1. マイページの「カレンダー」で、iPhone なら「iPhone のカレンダーに登録」を押す。確認が出て、登録すると予定が入る（シミュレーターでは確かめられないので、本物の iPhone で見る）
2. パソコンの Google カレンダーで、「他のカレンダー」の横の「＋」→「URL で追加」に URL を貼る

## 3. 元に戻す

サイトを前の版に戻す（Vercel の「Instant Rollback」）。表は残しておいて問題ない。登録したカレンダーは更新されなくなるので、各自で解除する。
