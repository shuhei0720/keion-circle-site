# 「何時から何時」と懇親会のありなしの、本番への入れ方

プラン: `.claude/plans/065-time-range.md`

## 1. データベース（マージの前）

`prisma/sql/2026-12-time-range.sql` を Supabase の SQL Editor で流す。列を6つ足すだけで、いまある中身は変えない。何度流しても結果は同じ。
流す前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確かめる。

流す前の確認:

```sql
SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('endsAt', 'afterParty');
-- 0行
SELECT (SELECT count(*) FROM "Poll") AS polls, (SELECT count(*) FROM "PollOption") AS options, (SELECT count(*) FROM "ActivitySchedule") AS activities, (SELECT count(*) FROM "Event") AS events;
-- 控えておく
```

流したあとの確認:

```sql
SELECT column_name, table_name, data_type, datetime_precision, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('endsAt', 'afterParty') ORDER BY 1, 2;
-- 6行。afterParty は ActivitySchedule・Event・Poll で boolean、endsAt は ActivitySchedule・Event・PollOption で timestamp without time zone、3。どれも YES
SELECT (SELECT count(*) FROM "Poll") AS polls, (SELECT count(*) FROM "PollOption") AS options, (SELECT count(*) FROM "ActivitySchedule") AS activities, (SELECT count(*) FROM "Event") AS events;
-- 流す前と同じ
```

足す環境変数は無い。列が無いままサイトを新しくすると、予定と日程調整が開けなくなる。必ず先に流す。

## 2. いまある日程調整と予定

終わりの日時と懇親会は空のまま。画面には、いままでどおり始まりの時刻だけが出て、懇親会の行は出ない。必要なものだけ、編集の画面で足す。

## 3. 元に戻す

サイトを前の版に戻す（Vercel の「Instant Rollback」）。列は残しておいて問題ない。前の版では、終わりの時刻と懇親会が出なくなるだけで、値は残る。

前の版で予定の日時を変えると、終わりの日時は元の日のまま残る。もう一度新しい版を出す前に、次で探して、出てきた予定の `endsAt` を NULL にする。同じ日の中で始まりだけを変えた予定は、これでは見つからない。戻している間に日時を変えた予定が無いかを、管理者にも聞く。

```sql
SELECT 'ActivitySchedule' AS t, id FROM "ActivitySchedule" WHERE "endsAt" <= "date" OR ("endsAt"::date > "date"::date AND "endsAt" > "date" + interval '12 hours')
UNION ALL SELECT 'Event', id FROM "Event" WHERE "endsAt" <= "date" OR ("endsAt"::date > "date"::date AND "endsAt" > "date" + interval '12 hours');
```
