# 本番への適用手順: サイトのリニューアル（2026年12月）

この手順は人が行う。エージェントは本番のデータベース・保存先に接続しない（`docs/rules/database.md`）。

> **実施の記録（2026-12-25）**: 今回は例外として、依頼者の明示の指示で、エージェントが Supabase のコネクタから次を行った。
>
> - 本番の実際の定義を読み取り、変更前の `schema.prisma` と違う点（出欠の重複防止の索引2つと、外部キー6本が無い）を確認。3章の SQL に足した
> - 2章のバックアップの代わりに、本番のデータベースの中の `backup_20261225` スキーマへ、全16テーブルの写しを取った
>   （GitHub Actions の `Database Backup` は手動で無効にされていたため、使わなかった。公開 API からは読めない場所）
> - 3章の SQL を適用。既存の行が1行も変わっていないこと、件数が同じことを確認
> - 1.4 の設定（行レベルセキュリティ）を、既存の16テーブルにも適用。いまのサイトが同じ内容を返すことを確認
>
> 2026-12-26 に、自動バックアップが動いていることを確かめ、了承を得て写し（`backup_20261225`）を消した。

所要時間の目安: 30〜40分（動画の一括変換は別。あとから好きなときに実行できる）

## 0. 先に知っておくこと

- データベースの変更は**追加だけ**（テーブル6つ、列4つ、本番に欠けていた索引2つと外部キー6本）。既存の行・列は書き換えない
- SQL を適用したあとも、**いまのサイトはそのまま動く**。だから「SQL を先に適用 → 動作を確認 → 新しいサイトを公開」の順で進められる
- 困ったら、Vercel で1つ前のデプロイに戻せば元のサイトに戻る（6章）。データベースを戻す必要はない
- 旧サイトにあって新サイトに無いもの: 活動報告テンプレートの編集画面（`Template` テーブルのデータは残る）
- **新規登録の流れが変わる**。名前とメールアドレスだけで登録 → 届いたメールのリンクを開く → そこでパスワードを決める、の順になる
  （他人のメールアドレスで先に登録してパスワードを決めておく、ということができなくなる）
- 公開の時点で**すでに発行されていたメールのリンクは使えなくなる**（確認メール・パスワード再設定メールの両方）。
  - 登録の途中（メール未確認）だった人: 新規登録の画面から、同じメールアドレスでもう一度登録してもらう。確認メールが届き直す
  - パスワードの再設定を頼んでいた人: 「パスワードを忘れたとき」から、もう一度頼んでもらう
  - すでにログインできている人には、影響が無い

## 1. 事前の確認（公開の前日までに）

### 1.1 プレビュー環境の接続先

Vercel の Settings → Environment Variables で、`DATABASE_URL` が **Preview** にも本番と同じ値で入っていないかを見る。

- 入っている場合: このブランチのプレビューは本番のデータベースにつながる。SQL を適用する前にプレビューを開くと、
  画面がエラーになる（データは壊れない）。プレビューで試したいときは、先に 3章の SQL を適用する
- 入っていない場合: プレビューは動かない。問題ない

### 1.2 Cloudflare R2（動画の保存先）の設定

新しいサイトは、長い動画を 8MB ずつに分けてブラウザから直接 R2 へ送る。

1. Cloudflare ダッシュボード → R2 → 動画のバケット → Settings → **CORS Policy** を確かめる。
   必要なのは「サイトの URL から `PUT` で送れること」と「`GET` で読めること」（「動画の管理」の画面が、保存済みの動画を軽くするときに読むため）。
   本番の設定はどちらも許可済み（`GET` は 2026-12-25 に確認）なので、**変更は要らない**。設定の例:

   ```json
   [
     {
       "AllowedOrigins": ["https://bold-osaka-keion.fyi"],
       "AllowedMethods": ["GET", "HEAD", "PUT"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   - `ExposeHeaders`（`ETag` の公開）は要らない。分けて送った部品の受領番号は、サーバーが R2 に問い合わせて集める
   - `AllowedOrigins` に無い URL（Vercel のプレビューなど）からは、動画を送れない

2. 同じ画面の **Object lifecycle rules** に「未完了のマルチパートアップロードを 1日で破棄」を追加する
   （Abort incomplete multipart uploads: 1 day）。途中でやめたアップロードの残りが自動で消える

3. 容量の目安: 変換後の動画は 1時間で約 0.85GB、10分で約 0.2GB。R2 の無料枠は 10GB

### 1.3 Supabase Storage（写真の保存先）の設定

新しいサイトは、写真をサーバー経由で保存する（旧サイトはブラウザから直接保存していた）。

本番は 2026-12-27 に閉じた（匿名キーでは、書き込み・削除・一覧の取り出しができない）。新しい保存先を作ったときは、次の2つを**この順で**行う。
設定する前でも動く（匿名キーで保存する）が、だれでもファイルを置ける状態になる。

1. Vercel の環境変数（Production）に追加して、再デプロイする

   | 変数 | 値 |
   | --- | --- |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role` のキー |

   このキーはブラウザに渡らない（`NEXT_PUBLIC_` を付けない）。

2. Supabase → Storage → `avatars` バケット → Policies で、匿名（anon）に許可しているポリシーを外す。
   バケットの公開（Public）はそのままにする。写真の URL は、ポリシーが無くても開ける。戻すときは次を流す

   ```sql
   CREATE POLICY "Allow all operations on avatars" ON storage.objects FOR ALL TO public USING (bucket_id = 'avatars');
   ```

3. **すぐに**、写真のアップロードとアイコンの変更ができることを確かめる。できなければ、外したポリシーを戻してから 1 をやり直す

2 の前に写真を上げられても、鍵が正しいとは限らない（鍵が無い・貼り間違えているときは、匿名キーで保存する）。確かめるのは必ず 2 のあと。
Vercel の Logs に `imageStorage.key` が出ていたら、鍵に余計な文字が混ざっている。貼り直したあと、過去の記録に `invalid header value` が無いかも見る
（あれば鍵の中身が記録に残っているので、`docs/maintainers.md` の5章のとおりに作り直す）。

順番を逆にすると（1 より先に 2 を行うと）、写真を保存できなくなる。

### 1.4 データベースが、外から直接読めない設定になっているか（重要）

Supabase は、データベースのテーブルを「公開 API」としても配っている。テーブルの**行レベルセキュリティ（RLS）が無効**だと、
ブラウザに配っている匿名キー（`NEXT_PUBLIC_SUPABASE_ANON_KEY`。だれでも見られる値）を使って、
サイトを通さずにテーブルを読み書きできてしまう（`User` テーブルなら、メールアドレスやパスワードのハッシュまで）。

2026-12-25 に全テーブルで有効にした。テーブルを足したときは、同じ設定になっているかを確かめる。

1. Supabase → SQL Editor で実行する

   ```sql
   SELECT tablename, rowsecurity AS rls_enabled, tableowner
   FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
   ```

2. `rls_enabled` が `false` のテーブルがあれば、有効にする（今回追加する6つのテーブルは、3章の SQL で有効になる）

   ```sql
   -- 実行する文を作る（これ自体は何も変えない）。出てきた文を確かめてから、貼り付けて実行する
   SELECT format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tablename)
   FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity;
   ```

   - ポリシーは作らない。「RLS が有効で、ポリシーが無い」＝公開 API からは何も読み書きできない、という状態にする
   - このサイトは、テーブルの持ち主（`tableowner`。ふつうは `postgres`）としてデータベースに接続するので、RLS を有効にしても動作は変わらない。
     `DATABASE_URL` の利用者名が `tableowner` と違う場合は、有効にする前に相談する（サイトから読めなくなる）
   - 写真の保存（Supabase Storage）は別の仕組みなので、影響しない
   - 有効にしたあと、サイトを開いて活動報告・予定・メンバーが表示されることを確かめる。
     表示されなくなったら `ALTER TABLE "<テーブル名>" DISABLE ROW LEVEL SECURITY;` で元に戻る

3. Supabase のダッシュボード（Advisors → Security）に「RLS Disabled in Public」の警告が出ていないことを確かめる

この確認は、今回のリニューアルとは独立している（いまのサイトでも同じ）。公開より先に済ませてよい。

### 1.5 そのほかの環境変数

変更なし（`AUTH_SECRET`・`NEXTAUTH_URL`・Google・Resend・R2 のキーはそのまま使う）。
ログインの Cookie 名も変えていないので、公開後もメンバーはログインしたままになる。

## 2. バックアップ

1. サイトの「管理メニュー → バックアップ」で「今すぐ保存」を押す（リニューアルの適用時はまだ無かったので、データベースの中に写しを取った）
2. 一覧に、いまの日時で出たことを確認する
3. 念のため、適用前の件数を控える（Supabase の SQL Editor で実行）

   ```sql
   SELECT
     (SELECT count(*) FROM "User") AS users,
     (SELECT count(*) FROM "Post") AS posts,
     (SELECT count(*) FROM "ActivitySchedule") AS activities,
     (SELECT count(*) FROM "Event") AS events,
     (SELECT count(*) FROM "ActivityParticipant") AS activity_participants,
     (SELECT count(*) FROM "EventParticipant") AS event_participants;
   ```

## 3. データベースへの適用

1. Supabase → SQL Editor を開く
2. `prisma/sql/2026-12-renewal.sql` の内容を貼り付けて実行する
   - 途中で失敗した場合は、全体が取り消される（`BEGIN` 〜 `COMMIT` で囲んである）
   - 同じ SQL をもう一度実行しても、結果は変わらない
3. 確認する

   ```sql
   -- 追加されたテーブル（6行返る。rls_enabled はすべて true）
   SELECT tablename, rowsecurity AS rls_enabled FROM pg_tables
   WHERE schemaname = 'public' AND tablename IN ('Poll', 'PollOption', 'PollResponse', 'PollAnswer', 'VideoAsset', 'RateLimit')
   ORDER BY tablename;

   -- 追加された列（3行返る。既定値が published / yes / yes）
   SELECT table_name, column_name, column_default FROM information_schema.columns
   WHERE table_schema = 'public' AND column_name = 'status'
     AND table_name IN ('Post', 'ActivityParticipant', 'EventParticipant')
   ORDER BY table_name;

   -- 追加された列（1行返る。中身はすべて空＝NULL のまま）
   SELECT column_name, is_nullable FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'User' AND column_name = 'passwordChangedAt';

   -- 既存の行が既定値で埋まっていること（3つとも 0 が返る）
   SELECT count(*) FROM "Post" WHERE status <> 'published';
   SELECT count(*) FROM "ActivityParticipant" WHERE status <> 'yes';
   SELECT count(*) FROM "EventParticipant" WHERE status <> 'yes';
   ```

4. 2章で控えた件数と変わっていないことを確かめる（同じクエリをもう一度実行）
5. **いまのサイト**を開いて、活動報告と予定がこれまでどおり表示されることを確かめる

`prisma migrate deploy` は実行しない（マイグレーションの履歴が本番と一致していないため。`docs/rules/database.md`）。

## 4. 新しいサイトの公開

1. このブランチのプルリクエストを `main` にマージする（Vercel が自動でデプロイする）
2. デプロイが終わったら、5章の確認を行う

## 5. 公開後の確認

スマホで、管理者のアカウントを使って確かめる。

| 確認すること | 見る場所 |
| --- | --- |
| ログインしたままになっている | ホーム |
| 活動報告が、これまでの分もすべて出ている。写真と動画が表示される | 活動報告 |
| 動画は、押すまで読み込まれない。押すと再生が始まる | 活動報告の個別ページ |
| 予定の日時が、これまでと同じ時刻で出ている（9時間ずれていない） | 予定 |
| 出欠を「参加 → 不参加 → 参加」と変えられる | 予定の一覧 |
| 日程調整を作って、回答して、削除できる | 日程調整 |
| 写真1枚と短い動画1本を付けて、下書きを保存できる。確認したら削除する | 活動報告 → 書く |
| メンバーの一覧が出る。サイト管理者には「メンバーの管理」が出る | メンバー |
| 自分の別のメールアドレスで新規登録する → メールが届く → リンクからパスワードを決める → ログインした状態になる。確認したら、メンバーの管理から削除する | 新規登録 |
| 「パスワードを忘れたとき」からメールが届き、新しいパスワードでログインできる（試すなら、上で作った確認用の登録で） | ログイン |

動画のアップロードが失敗する場合は、まず 1.2 の CORS の設定（`AllowedOrigins` にサイトの URL があるか、`AllowedMethods` に `PUT` があるか）を確かめる。

## 6. 元に戻す方法

- **サイトを戻す**: Vercel → Deployments → 1つ前の本番デプロイ → Promote to Production
- **データベースは戻さない**。追加したテーブルと列は、旧サイトからは使われないだけで害がない
- 戻したあとの見え方の違い:
  - 新サイトで「未定」「不参加」と答えた人が、旧サイトでは参加者として表示される（旧サイトは行があれば参加とみなすため。データは残っている）
  - 新サイトで保存した「下書き」の活動報告が、旧サイトでは公開された報告として表示される。戻す前に、下書きを公開するか削除する
  - 日程調整は旧サイトに画面が無い（データは残る）
  - 新サイトで登録の途中（メールのリンクを開く前）の人は、旧サイトではログインも確認もできない。新サイトに戻してから、登録をやり直してもらう

## 7. 公開後、落ち着いてからやること

### 7.1 これまでの動画を再生しやすくする（任意）

すでに保存されている動画は、撮ったままの大きさで、再生が始まるまで時間がかかる。再生用の軽い版を追加できる。
元の動画は消さない・書き換えない。

YouTube とつないだあとは、軽くする代わりに YouTube へ移す（`docs/release/2026-12-youtube.md` の6章）。以下は、つないでいないときの方法。

管理者でログインし、管理メニューの「動画の管理」を開いて、1本だけ「軽くする」を押す。
報告の画面で再生を確かめてから、「残りを軽くする」を押す。パソコンの Chrome を Wi-Fi につないで使う。

- 途中で止めても、終わった分は残る。もう一度押せば続きから進む
- 元に戻すには、`UPDATE "VideoAsset" SET "playUrl" = NULL, "bytes" = NULL, "duration" = NULL WHERE url = '<元の動画の URL>';`
  （元の動画がそのまま再生され、「動画の管理」の一覧にも、もう一度出る）
- 手元で測った例: 1080p・17Mbps の 40秒の動画が 83MB → 12.6MB

### 7.2 保存先に残るファイル（知っておくこと）

- 活動報告のフォームで送ったあと「外す」を押した写真・動画、報告から外して保存した写真・動画、消した報告の写真・動画は、保存先からも消える
- 写真や動画を送ったあと、**保存せずにページを閉じた場合**は、送った分が保存先に残る（どの報告にも使われないファイルになる）。
  量が気になってきたら、保存先の一覧と `Post` の `images`・`videoUrls` を突き合わせて消す。自動で消す仕組みは、まだ無い
- 動画の送信が途中で止まった分（まとめる前の部品）は、1.2 の「未完了のマルチパートアップロードを 1日で破棄」で消える

### 7.3 サイト管理者を作る・パスワードを入れ直す

`scripts/create-admin.js` は、ローカル以外のデータベースに対しては、接続先のホスト名を確かめないと動かないようにした。

```bash
( printf '接続文字列: '; read -rs DATABASE_URL; printf '\n新しいパスワード: '; read -rs NEW_PASSWORD; echo; export DATABASE_URL
  node scripts/create-admin.js <メールアドレス> "$NEW_PASSWORD" --confirm-host=<DATABASE_URL のホスト名> )
```

接続文字列は、利用者名（`postgres.<プロジェクトの ID>`）が本番のプロジェクトのものかを、貼る前に確かめる（打ち終わると、すぐに書き込む）。
どちらも引用符は付けない。「新しいパスワード:」と出るのを待ってから、パスワードを打つ（打ったものは、画面にも、コマンドの履歴にも残らない）。
接続文字列を `.env` や `.env.local` に書かない（残しておくと、手元のつもりで流したコマンドが本番につながる）。

パスワードを入れ直すと、その人の、それより前のログインは無効になる。

### 7.4 使われていないテーブル

`Message`・`ChatRoom` など、いまのサイトで使っていないテーブルはそのまま残している。消す場合は別の作業として、バックアップを取ってから行う。
