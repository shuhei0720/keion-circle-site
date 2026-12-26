# 動画を YouTube に上げる機能の、本番への入れ方とつなぎ方

プラン: `.claude/plans/008-youtube-videos.md`

## 1. データベース（マージの前）

`prisma/sql/2026-12-youtube.sql` を Supabase の SQL Editor で流す。表を2つ足すだけで、いまある表は変えない。何度流しても結果は同じ。
流す前に、「バックアップ」の画面で控えを1つ作る。

流す前の確認:

```sql
SELECT relname FROM pg_class WHERE relname IN ('YouTubeConnection', 'YouTubeVideo');
-- 0行（まだ無い）
```

流したあとの確認:

```sql
SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('YouTubeConnection', 'YouTubeVideo');
-- 2行とも relrowsecurity = true

SELECT (SELECT count(*) FROM "YouTubeConnection") AS connections, (SELECT count(*) FROM "YouTubeVideo") AS videos;
-- どちらも 0
```

足す環境変数は無い。`YOUTUBE_DEV_ENDPOINT` は手元のテスト用なので、本番に入れない。
つながない間は、動画はこれまでどおりサイトの保存先（R2）に入る。

## 2. つなぐ（サイト管理者・はじめの1回）

「動画の管理」（`/posts/videos`）にも同じ手順が出る。ログイン用のクライアントを作った Google アカウントで進める。

1. <https://console.cloud.google.com/apis/library/youtube.googleapis.com> を開き、上のプロジェクト名がログイン用のものか確かめて「有効にする」
2. <https://console.cloud.google.com/auth/clients> でログイン用のクライアントを開き、「承認済みのリダイレクト URI」に
   `https://<サイトのドメイン>/api/youtube/callback` を足して保存する（正しい値は「動画の管理」に出る）。いまある URI は消さない
3. <https://console.cloud.google.com/auth/audience> で、公開ステータスが「本番環境」か確かめる。「テスト中」だと、7日で接続が切れる
4. 15分を超える動画を上げるなら、<https://www.youtube.com/verify> でチャンネルの電話番号を確認する
5. サイトの「動画の管理」で「YouTube とつなぐ」を押し、動画を置くチャンネルを選ぶ。
   「このアプリは Google で確認されていません」と出たら、「詳細」から進む（自分たちのサイトなので問題ない）。
   YouTube の権限にチェックを入れて「続行」

## 3. 確かめる

1. 1分ほどの動画を選んで、活動報告を下書きで保存する（下書きなら、お知らせメールは届かない）
2. 「動画の管理」に出て、しばらくすると「処理中」が消える。YouTube Studio では「限定公開」になっている
3. 下書きから動画を外して保存すると、YouTube からも消える
4. 公開済みの報告に動画を付けて保存すると、YouTube の題名が報告の題名になる（公開済みの報告を直しても、メールは届かない）

## 4. 元に戻す

「動画の管理」で「接続を切る」（接続が切れた状態でも押せる）。上げた動画は YouTube に残り、報告でもそのまま見られる。次に選ぶ動画は、サイトの保存先に入る。
表は残しておいて問題ない。

## 5. 知っておくこと

- 音楽の権利で止められたら「動画の管理」に出る。異議は YouTube Studio からしか出せない
- YouTube の動画は、サイトからダウンロードできない
- `AUTH_SECRET` を変えると、保存した鍵が読めなくなる。変える前に「接続を切る」を押し、変えたあとでつなぎ直す。先に変えてしまったら、前の鍵を <https://myaccount.google.com/permissions> で取り消す
- 6か月使わないと鍵が切れるので、毎日の自動バックアップのときに1回使う。切れたら、お知らせメールを受け取る設定のサイト管理者にメールが届く
