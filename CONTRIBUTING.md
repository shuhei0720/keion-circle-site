# 開発に参加する

BOLD 軽音の部員が直していくサイト。コードは公開している。
コードを書かなくても、[issue](https://github.com/shuhei0720/keion-circle-site/issues/new/choose) に不具合や要望を書けば参加になる。

- 何を入れるかは、部員の使いやすさで決める。部の使い方に合わない提案は断ることがある
- 見て決めるのはメンテナー。いまはリポジトリの持ち主（`shuhei0720`）
- [やりとりの約束](CODE_OF_CONDUCT.md)を守る

## 必ず守ること

1. 本番のデータベースと保存先につながない。手元のデータで試す
2. パスワード・鍵・接続文字列をコミットしない
3. メンバーの名前・メールアドレス・連絡先を、コード・issue・PR に書かない。スクリーンショットは手元の初期データで撮る
4. 人が写っている写真と動画を、コード・issue・PR に入れない。サイトで使うものは、本人の了承をもらってから、部の連絡でメンテナーに渡す

ここに書いたものは、だれでも見られる。一度 push すると、あとで消しても履歴に残る。
2〜4 をやってしまったら、[`SECURITY.md`](SECURITY.md) の手順ですぐ知らせる。

## はじめの1回だけ

招待は要らない。[GitHub](https://github.com/signup) のアカウントを作り、次の3つを入れておく。

- [Git](https://git-scm.com/downloads) と [GitHub CLI](https://cli.github.com/)（入れたら `gh auth login` でログインする）
- [Node.js](https://nodejs.org/) 22 以上
- [PostgreSQL](https://www.postgresql.org/download/) 15 以上

1. [リポジトリ](https://github.com/shuhei0720/keion-circle-site)の右上の「Fork」を押し、自分用の写しを作る
2. 写しを手元に落とす

   ```bash
   git clone https://github.com/<自分のユーザー名>/keion-circle-site.git
   cd keion-circle-site
   git remote add upstream https://github.com/shuhei0720/keion-circle-site.git
   ```

3. コミットに載る名前とメールアドレスを決める。**そのまま公開される**ので、ふだんのアドレスは使わない。
   [GitHub のメールの設定](https://github.com/settings/emails)で「Keep my email addresses private」を入れると出る、`users.noreply.github.com` のアドレスを使う

   ```bash
   git config user.name "<GitHub のユーザー名>"
   git config user.email "<…@users.noreply.github.com>"
   ```

4. [README の「手元で動かす」](README.md#手元で動かす)に沿って起動する

手順どおりに動かなかったら、そこを issue に書く。README を直す PR も歓迎する。

誤字だけなら、手元の準備は要らない。GitHub でファイルを開いて鉛筆のボタンを押すと、そのまま PR を出せる。

## 作業の流れ

### 1. 先に相談する

| 直すもの | 始める前にすること |
| --- | --- |
| 誤字、1〜2行で済む直し | 何もいらない。そのまま PR を出す |
| 不具合 | issue を立てる。再現の手順を書く |
| 機能の追加、見た目や動きの変更 | issue で相談し、メンテナーの返事を待つ。作ってから断られるのを防ぐため |
| データベースの変更、パッケージの追加 | 同上。理由も書く |

- どれから始めるか迷ったら、[`good first issue`](https://github.com/shuhei0720/keion-circle-site/labels/good%20first%20issue) の付いた issue を見る
- 前に決めたことと、その理由は [`docs/adr/`](docs/adr/README.md) にある。それを変える提案なら、どれを変えるかを issue に書く
- 始めるときは、issue に「やります」と書く。2週間動きが無ければ、ほかの人が引き継いでよい
- 相談の issue には、何を・どう変えるか・どう確かめるかを書く。AI に作らせるときは、代わりに[プラン](docs/development-flow.md)を書かせる

### 2. ブランチを切る

```bash
git switch main
git pull upstream main
git switch -c fix/attendance-button
```

フォークせずに作業している人（メンテナー）は、`upstream` を `origin` と読み替える。

名前は `種別/短い英語` にする（種別は「4. コミットする」の表）。1つのブランチでやることは1つにする。

### 3. 直して、確かめる

```bash
npm run lint
npx tsc --noEmit
npm run test:unit
```

- はじめに [`coding-style.md`](docs/rules/coding-style.md) を読む。画面の文を変えるなら [`architecture.md`](docs/rules/architecture.md) の「画面の言葉」、置き場所に迷ったら同じ文書の「構造」を見る
- 動きを変えたら、テストも足す（[`testing.md`](docs/rules/testing.md)）。[要件定義](docs/requirements/2026-12-renewal.md)に書いてある動きなら、そこも直す
- 前の大きな決定を変えたら、[`docs/adr/`](docs/adr/README.md) に1枚足す。書き方が分からなければ、メンテナーが書く
- データベースを読み書きする所を変えたら、`npm run test:integration` も流す
- 画面を変えたら、スマートフォンの幅で実際に操作する。配色は2つあるので、両方で見る（フッターのボタンで切り替わる）
- 画面を操作するテスト（E2E）は、PR を出すと自動で流れる。手元で流さなくてよい

### 4. コミットする

`種別: 日本語の要約` と書く。例: `fix: 出欠のボタンを2回押すと取り消される不具合を直す`

| 種別 | 使うとき |
| --- | --- |
| `feat` | 機能の追加・変更 |
| `fix` | 不具合の直し |
| `perf` | 速くする |
| `refactor` | 動きを変えずに、構造だけ直す |
| `test` | テストだけ |
| `docs` | 文書だけ |
| `chore` | 設定・パッケージなど、上のどれでもないもの |

- 要約には「何がどう変わるか」を書く。「修正」「対応」だけにしない
- 理由が要約だけで伝わらなければ、1行空けて本文に書く
- `refactor` とほかの変更を、同じ PR に混ぜない

### 5. PR を出す

`git push -u origin fix/attendance-button` のあと、GitHub に出る「Compare & pull request」を押す。

- 題名もコミットと同じ形にする。マージしたあと、`main` の履歴に残る
- 本文はひな形に沿って書く。小さい直しなら「課題」と「解決策」だけでよい
- 画面を変えたら、スマートフォンの幅のスクリーンショットを貼る
- 書きかけで見てほしいときは、Draft（下書き）で出す
- PR を出すと、自動のテスト（CI）が流れる。はじめての PR では、メンテナーが許可するまで動かないことがある
- CI が赤いときは、原因を直す。分からなければ PR に書いて聞く。テストを消す・飛ばす・ゆるめることで通さない

### 6. レビューを受ける

- メンテナーが見る。だれでもコメントしてよい
- 指摘には、直したか、直さない理由を返す。全部に従う必要はない
- 見る側は、「必ず」直すものと「できれば」直すものを分けて書く
- 1週間たっても返事が無ければ、PR に一言書く。部員なら部の連絡でもよい

### 7. マージ

CI が全部通り、「必ず」の指摘が無くなったら、メンテナーがマージする。
`main` に直接 push しない。メンテナーも、必ず PR を通す。

マージすると、数分で本番のサイトに出る。開いて確かめ、おかしければ PR に書く。

## AI を使うとき

使ってよい。[`AGENTS.md`](AGENTS.md) に AI 向けの決まりがある。

- 出てきたコードは自分で読み、動かす。聞かれて説明できないものは出さない
- 鍵やメンバーの個人情報を、AI に貼らない

## コードと素材の権利

- PR で送ったコードと文書は、このリポジトリと同じ[ライセンス](README.md#ライセンス)で公開される
- 自分で書いたもの・撮ったものか、使ってよいと確かめたものだけを入れる。よそのコードや画像は、出どころと条件を PR に書く
- 音源・歌詞・楽譜は入れない
