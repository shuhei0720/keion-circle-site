# 予定の準備と担当の、本番への入れ方

プラン: `.claude/plans/034-schedule-tasks.md`

## 1. データベース（マージの前）

`prisma/sql/2026-12-schedule-tasks.sql` を Supabase の SQL Editor で流す。表を1つ足すだけで、いまある表の中身は変えない。何度流しても結果は同じ。
流す前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確かめる。

流す前の確認:

```sql
SELECT relname FROM pg_class WHERE relname = 'ScheduleTask';
-- 0行（まだ無い）
SELECT (SELECT count(*) FROM "User") AS users, (SELECT count(*) FROM "ActivitySchedule") AS activities, (SELECT count(*) FROM "Event") AS events;
-- 控えておく
```

流したあとの確認:

```sql
SELECT relname, relrowsecurity FROM pg_class WHERE relname = 'ScheduleTask';
-- 1行。relrowsecurity は true
SELECT conname, confdeltype FROM pg_constraint WHERE contype = 'f' AND conrelid = '"ScheduleTask"'::regclass ORDER BY 1;
-- 3行。confdeltype は ScheduleTask_userId_fkey だけが n、残りの2つは c
SELECT (SELECT count(*) FROM "User") AS users, (SELECT count(*) FROM "ActivitySchedule") AS activities, (SELECT count(*) FROM "Event") AS events;
-- 流す前と同じ
```

足す環境変数は無い。表が無いままサイトを新しくすると、ホームと予定のページが開けなくなる。必ず先に流す。

## 2. 確かめる

1. ホームと、予定のページが開く
2. 管理者で予定のページを開くと「準備」がある（担当を決めるとメールが届くので、試しに決めない）

## 3. 元に戻す

サイトを前の版に戻す（Vercel の「Instant Rollback」）。表は残しておいて問題ない。
