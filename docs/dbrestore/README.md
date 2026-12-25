# バックアップと復元

## どこに、何があるか

- 毎日 朝4時台に、データベースの内容を Cloudflare R2 の非公開バケット（`BACKUP_BUCKET_NAME`）へ保存している（`src/features/backup`）
- 置き場所: `db/2026-12-25T19-03-21Z-auto.json.gz`（日時は UTC。日本時間は9時間足す）。`manual` は、画面の「いますぐ保存」で作ったもの
- 残す分: 30日以内はすべて、それより古い分は月ごとに1つを12か月
- 入っているもの: すべてのテーブル（`Session`・`VerificationToken`・`RateLimit` は除く）。写真・動画のファイルは入らない
- メールアドレスとパスワードのハッシュを含む。**ファイルを人に渡さない・リポジトリに置かない・使い終わったら消す**

状態は、サイトの「管理メニュー → バックアップ」（サイト管理者だけ）で確かめられる。失敗した日は、サイト管理者にメールが届く。

## 設定（最初の1回）

「管理メニュー → バックアップ」を開くと、手順と、貼り付ける値が出る。必要なのは次の2つ。

| 環境変数（Vercel の Production） | 値 |
| --- | --- |
| `BACKUP_BUCKET_NAME` | R2 に作った非公開バケットの名前。動画のバケットとは別にする |
| `CRON_SECRET` | 長いランダムな文字列（`openssl rand -hex 24`） |

R2 の API トークンが、このバケットにも読み書きできるようになっていること。

## 消えたデータを戻す（人が行う）

「消えた行だけを足す」形で戻す。いまある行は書き換えないので、間違えて実行しても、いまのデータは壊れない。
（書き換えてしまった内容を元に戻したいときは、ファイルの中の該当する行を見て、画面から直す）

1. 先に「いますぐ保存」を押して、いまの状態も残しておく
2. Cloudflare の R2 の画面で、戻したい日のファイルをダウンロードする
3. 手元のデータベースで試す（`.env.local` は手元を指していること）

   ```bash
   node scripts/restore-backup.js <ファイル>            # 足せる行を数えるだけ
   node scripts/restore-backup.js <ファイル> --apply    # 手元に足して、画面で確かめる
   ```

4. 本番に行う。接続情報を入れたファイル（例 `.env.production.local`）を用意し、まず数えるだけ、次に `--apply` を付ける

   ```bash
   node scripts/restore-backup.js <ファイル> --env .env.production.local --confirm-host=<データベースのホスト名>
   node scripts/restore-backup.js <ファイル> --env .env.production.local --confirm-host=<データベースのホスト名> --apply
   ```

5. サイトで確かめたあと、ダウンロードしたファイルと接続情報のファイルを消す

データベースを丸ごと失ったとき（新しい Supabase のプロジェクトを作るとき）は、先に空のテーブルを作ってから（`npx prisma db push`）、同じ手順で戻す。
そのあと `docs/release/2026-12-renewal.md` の 1.4 に沿って、行レベルセキュリティを有効にする。

## 以前の形のバックアップ

2026年12月より前の GitHub Actions 版（`db_backup_*.sql.enc.gz`）は、`scripts/restore-encrypted-backup.sh` で復号できる。
GitHub の成果物は公開リポジトリだとだれでも取れるため、この版は廃止した。
