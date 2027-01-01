# メンテナーの手引き

リポジトリの持ち主と、マージを任された人がすること。直しを送る人は読まなくてよい。

## 1. はじめに一度だけ

### 1.1 `main` を守る

`main` に入ったものは、そのまま本番に出る。間違えて直接 push しないように、GitHub に止めてもらう。

[Settings → Rules → Rulesets](https://github.com/shuhei0720/keion-circle-site/settings/rules) で「New ruleset」→「New branch ruleset」を押し、次のとおりに入れて「Create」を押す。

| 項目 | 入れるもの |
| --- | --- |
| Ruleset name | `main` |
| Enforcement status | Active |
| Target branches | Include default branch |
| Restrict deletions | チェックする |
| Block force pushes | チェックする |
| Require a pull request before merging | チェックする。承認の数は0のまま（自分の PR は自分で承認できないため） |
| Require status checks to pass | チェックし、`Lint`・`Type Check`・`Unit Tests`・`Integration Tests`・`E2E Tests`・`E2E Tests (iPhone)`・`Build` を足す |

### 1.2 安全の問題を、非公開で受け取れるようにする

[Settings → Advanced Security](https://github.com/shuhei0720/keion-circle-site/settings/security_analysis) の「Private vulnerability reporting」で「Enable」を押す。

## 2. フォークから PR が来たとき

まだだれも確かめていないコードなので、動かす前に中身を見る。

- CI が承認待ちなら、`.github/`・`package.json`・`scripts/` の差分を読んでから「Approve workflows to run」を押す
- Vercel が「Authorize」を求めても押さない。押すと、そのコードが確認用のサイト（プレビュー）で動き、Vercel に置いた鍵を読める場合がある。画面は手元で動かして確かめる
- 見る順番: 本番のデータに触るか → 認可と個人情報 → 動き → 書き方
- データベースの変更があれば、本番に適用してからマージする（[`docs/rules/database.md`](rules/database.md)、[`docs/development-flow.md`](development-flow.md) の「データベースの変更を含むとき」）
- CI が全部通ってからマージする。Vercel は CI の結果を待たずに本番へ出す
- マージは「Squash and merge」にそろえ、題名が `種別: 日本語の要約` になっているかを見る
- マージしたあと本番がおかしければ、PR の「Revert」で戻す
- 断るときは、理由を書いて閉じる

はじめての人に向いた issue には `good first issue` を付ける。直す場所と、どうなれば終わりかまで書いておく。

## 3. マージを任せる人を増やすとき

何度も PR を送ってくれた部員に頼む。個人のリポジトリでは、招いた人は全員が `main` にマージできる。読むだけの権限は選べない。
ふつうに直しを送るだけなら、招待は要らない。

招く前に、次の2つを済ませる。

1. 1.1 の設定を変える: 承認の数を1、Code Owners のレビューを必須にする。Bypass list に Repository admin を足し、右の「⋮」で「For pull requests only」にする（持ち主が、自分の PR をマージできるように）
2. 確認用のサイトから、本番の鍵を外す。招いた人が push したブランチは、確認なしで確認用のサイトになる。
   [Vercel の Environment Variables](https://vercel.com/shuheis-projects-9dfe3053/keion-circle-site/settings/environment-variables) で、5章の表の変数が Preview にも付いていたら外す（外すと、確認用のサイトは動かなくなるか、作られなくなる）

招くのは [Settings → Collaborators](https://github.com/shuhei0720/keion-circle-site/settings/access) の「Add people」から。
Vercel・Supabase・Cloudflare・Google・Resend・Claude の画面には招かない。開発には要らない。

## 4. 任せた人が抜けるとき

[Settings → Collaborators](https://github.com/shuhei0720/keion-circle-site/settings/access) で「Remove」を押す。書いたコードはそのまま残る。

## 5. 鍵が漏れたとき

リポジトリから消しても、履歴と写しに残る。先に鍵を作り直し、古い鍵を使えなくする。
新しい値は [Vercel の Environment Variables](https://vercel.com/shuheis-projects-9dfe3053/keion-circle-site/settings/environment-variables) に入れ、再デプロイする。

| 漏れたもの | 作り直す場所 | 影響 |
| --- | --- | --- |
| `DATABASE_URL`・`DIRECT_URL` | [Supabase](https://supabase.com/dashboard) のデータベースの設定でパスワードを変える | 再デプロイが終わるまで、サイトが動かない |
| `SUPABASE_SERVICE_ROLE_KEY` | [Supabase](https://supabase.com/dashboard) の API キーの設定 | 再デプロイが終わるまで、写真を足せない |
| `R2_ACCESS_KEY_ID`・`R2_SECRET_ACCESS_KEY` | [Cloudflare](https://dash.cloudflare.com/) の R2 の API トークン | 再デプロイが終わるまで、動画の追加と自動バックアップが止まる。同じ鍵でバックアップも読めるので、中身（メールアドレス、パスワードのハッシュ、カレンダーと日程調整の回答用の URL）も見られたものとして扱う。カレンダーの URL は、使う人にマイページで作り直してもらう。受付中の日程調整は作り直す |
| `AUTH_SECRET`・`NEXTAUTH_SECRET` | 自分で作る（`openssl rand -base64 32`） | 全員がログインし直す。YouTube は先に「接続を切る」を押し、変えたあとでつなぎ直す。スマホの通知は届かなくなるので、`PushDevice` の表を空にして、使う人に入れ直してもらう。「AIに頼む」の接続元ごとの使用量は0に戻る |
| `GOOGLE_CLIENT_SECRET` | [Google Cloud のクライアント](https://console.cloud.google.com/auth/clients) | 再デプロイが終わるまで、Google でログインできない |
| `RESEND_API_KEY` | [Resend の API Keys](https://resend.com/api-keys) | 再デプロイが終わるまで、メールが届かない |
| `YOUTUBE_API_KEY` | [Google Cloud の認証情報](https://console.cloud.google.com/apis/credentials) | 再デプロイが終わるまで、課題曲と曲の候補の動画を探せない（鍵を消したときは、「動画の管理」でつないだチャンネルの鍵で探す） |
| `ANTHROPIC_API_KEY` | [Claude Console](https://platform.claude.com/) | 再デプロイが終わるまで、「AIに頼む」が使えない |

メンバーの個人情報や写真が漏れたときは、本人に知らせ、GitHub に[履歴からの削除を頼む](https://support.github.com/request/remove-data)。

## 6. トップの写真を替える・外すとき

ログイン前のトップの写真は、リポジトリに入れず、写真の保存先に置いてある。本人の了承をもらった写真だけを使う。

1. 縦長（600×800）の webp に切り出す。顔は横の真ん中・上から4割の高さに置く
2. [Supabase](https://supabase.com/dashboard) の Storage で、`avatars` の `top` フォルダに、新しい名前（`red-20270320.webp` のように日付を変える）で置く。同じ名前で上書きすると、前に見た人には古い写真が1年間出る
3. `src/features/shell/components/TopHeader.tsx` の名前を変えて、本番に出す。枚数を変えるなら `e2e/layout.spec.ts` も直す
4. 本番のトップを開いて、写真が全部出るのを見てから、使わなくなった写真を保存先から消す

本人から取り下げを頼まれたときは、3 で並びから外し、4 で消す。消したあとに写真の URL を開いて、もう出ないかを見る（しばらく配信の控えが残ることがある）。2026年12月までの写真は、リポジトリの履歴にも残っている。頼まれたら、5章の最後のリンクから GitHub に削除を頼む。
