# 動画のサムネの、本番への入れ方

こう決めた理由: [ADR 0014](../adr/0014-video-thumbnails.md)

## 1. データベース（マージの前）

`prisma/sql/2026-12-thumbnails.sql` を Supabase の SQL Editor で流す。列を4つ足すだけで、いまある中身は変えない。何度流しても結果は同じ。
流す前に、サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押し、一覧に出たことを確かめる。

流す前の確認:

```sql
SELECT column_name FROM information_schema.columns WHERE table_name = 'YouTubeVideo' ORDER BY ordinal_position;
-- photoUrls・photoBlurred・photoUrl・thumbnail が無い
SELECT count(*) AS videos, count("sourceUrl") AS originals FROM "YouTubeVideo";
-- 控えておく
```

流したあとの確認:

```sql
SELECT column_name, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'YouTubeVideo' AND column_name IN ('photoUrls', 'photoBlurred', 'photoUrl', 'thumbnail') ORDER BY 1;
-- 4行
SELECT count(*) AS videos, count("sourceUrl") AS originals FROM "YouTubeVideo";
-- 流す前と同じ
```

足す環境変数は無い。列が無いままサイトを新しくすると、「動画の管理」が開けず、動画も上げられなくなる。必ず先に流す。

## 2. いまある動画に付ける

1. 管理者で「動画の管理」（`/posts/videos`）を開く。元の動画から写真を取るので、Wi-Fi につなぐ
2. 「サムネの無い動画」の「すべて付ける」を押し、終わるまで画面を閉じない。途中で閉じても、終わった分は残る
3. 元の動画が残っている動画は、このボタンを押すまで付かない。毎朝の処理が自動で付けるのは、元の動画が残っていない動画だけ
4. 「YouTube の上限で、いまはここまでです」と出ても、写真は取り終わっている。残りは毎朝4時ごろの処理が、時間の許す分だけ自動で付ける。急ぐときは、上限が戻ってから（冬は17時、夏は16時）もう一度押す
5. 元の動画を消すボタンは、写真を取り終えた動画の分だけに効く。サムネが全部付いてから押す

## 3. 元に戻す

サイトを前の版に戻す（Vercel の「Instant Rollback」）。列は残しておいて問題ない。付いたサムネは YouTube に残る。
前の版で動画を消すと、サムネ用の写真（保存先の `thumbnails/<動画>/`）は消えずに残る。戻したままにするときは、消した動画の分を Cloudflare の画面から消す。
