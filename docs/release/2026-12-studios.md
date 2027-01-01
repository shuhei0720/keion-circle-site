# スタジオの空きの、本番への入れ方

こう決めた理由: [ADR 0017](../adr/0017-studio-openings.md)

## 1. データベース（マージの前）

`prisma/sql/2026-12-studios.sql` を Supabase の SQL Editor で流す。表を1つ足し、はじめの3店を入れる。いまある表の中身は変えない。何度流しても結果は同じ（あとから店を足し引きしていれば、そのまま残る）。
流す前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確かめる。

流す前の確認:

```sql
SELECT relname FROM pg_class WHERE relname = 'UsualStudio';
-- 0行（まだ無い）
```

流したあとの確認:

```sql
SELECT relname, relrowsecurity FROM pg_class WHERE relname = 'UsualStudio';
-- 1行。relrowsecurity は true
SELECT "id" FROM "UsualStudio" ORDER BY "createdAt";
-- 3行。studiol-673、studiol-682、246-11
```

足す環境変数は無い。表が無いままサイトを新しくすると、「日程を決める」画面が開けなくなる。必ず先に流す。

## 2. 確かめる

1. 受付中の日程調整を開き、「日程を決める」を押す。いつもの3店の空きが出る（決めるボタンは押さない）
2. 「ほかの店を探す」に駅名を入れると、店が出る

空きが「不明」のままなら、Vercel の Logs で `studio.openings.failed` を探す。`status 403` などは予約サイトに断られた、`changed` が付くものは予約サイトの作りが変わった。どちらのときも、電話と予約ページは使える。

## 3. 元に戻す

サイトを前の版に戻す（Vercel の「Instant Rollback」）。表は残しておいて問題ない。
予約サイトから読むのをやめてほしいと言われたら、`src/features/studios/studio-list.ts` からその店を外す。
