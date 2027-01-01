# 動画に付ける曲の、本番への入れ方

こう決めた理由: [ADR 0008](../adr/0008-song-parts-by-name.md)

## 1. データベース（マージの前）

`prisma/sql/2026-12-post-songs.sql` を Supabase の SQL Editor で流す。表を1つ足すだけで、いまある表の中身は変えない。何度流しても結果は同じ。
流す前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確かめる。

流す前の確認:

```sql
SELECT relname FROM pg_class WHERE relname = 'PostSong';
-- 0行（まだ無い）
SELECT (SELECT count(*) FROM "Post") AS posts, (SELECT count(*) FROM "Event") AS events;
-- 控えておく
```

流したあとの確認:

```sql
SELECT relname, relrowsecurity FROM pg_class WHERE relname = 'PostSong';
-- 1行。relrowsecurity は true
SELECT conname, confdeltype FROM pg_constraint WHERE contype = 'f' AND conrelid = '"PostSong"'::regclass ORDER BY 1;
-- 2行。confdeltype は PostSong_eventId_fkey が n、PostSong_postId_fkey が c
SELECT (SELECT count(*) FROM "Post") AS posts, (SELECT count(*) FROM "Event") AS events;
-- 流す前と同じ
```

足す環境変数は無い。表が無いままサイトを新しくすると、活動報告のページが開けなくなる。必ず先に流す。

## 2. 確かめる

1. 活動報告のページが開き、動画が再生できる
2. 管理者で、ライブの報告を開くと「動画に曲を付ける」が出る（保存すると弾いた人に知らせが届くので、試しに保存しない）
3. マイページの「自分の演奏」が開く

## 3. 元に戻す

サイトを前の版に戻す（Vercel の「Instant Rollback」）。表は残しておいて問題ない。
