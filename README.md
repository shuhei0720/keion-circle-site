# BOLD 軽音 メンバーサイト

BOLD 大阪軽音部のメンバー専用サイトです。練習やライブの **日を決める → 集まる → 記録を残す** を、1つの流れで扱います。

## できること

| | 内容 |
| --- | --- |
| **日程調整** | 候補の「何時から何時」を出して、メンバーが ○ △ × で答える。登録していない人も、案内文の URL から名前を入れて答えられる。決めると、予定が自動で作られ、回答がそのまま出欠になる。決める画面には、いつものスタジオの空きと、電話・予約ページが出る |
| **練習・ライブ** | 練習とライブは別のページで見る。終わりの時刻と懇親会のありなしも入れられる。ライブの一覧には、演奏する曲と担当も出る。出欠は一覧から1回押すだけ。カレンダーへの追加、案内文のコピー。スタジオの予約などの準備と、その担当も付けられる |
| **曲** | ライブで演奏する曲の候補を出し合い、◎ ○ △ の持ち票で投票する。決めると、ライブの課題曲に担当ごと入る。演奏した曲は、いつ・だれがどのパートだったかの一覧になる |
| **集金** | スタジオ代などを、だれがいくら払ったかの表。補助などを渡すときにも使う。期限の前日に、払っていない人へメールが届く |
| **活動報告** | ブログ形式の記録。開催が終わった予定から、日時・場所・参加者が入った下書きが作れる。写真・動画・YouTube を付けられる。曲名・場所・名前で探せる |
| **ホーム** | 自分が「いま答えること」（未回答の日程調整・出欠・曲の投票、払っていない集金、担当の準備、管理者は報告待ちと担当の決まっていない準備）が最初に出る |
| **メンバー** | 名簿とプロフィール。サイト管理者は役割の変更・削除 |
| **登録とログイン** | 名前とメールアドレスで登録 → 届いたメールのリンクでパスワードを決める。Google でもログインできる |

動画は、スマホで撮ったままの大きなファイル（1時間ほどの長さまで）をそのまま選べます。
ブラウザの中で再生しやすい大きさに変換し、分割して送信します。見る側は、再生を押すまで動画を読み込みません。
部の YouTube チャンネルとつなぐと、代わりに YouTube の限定公開に上がり、題名と削除もサイトから反映されます（つなぎ方は `docs/release/2026-12-youtube.md`）。

### 役割

| 役割 | できること |
| --- | --- |
| 未ログイン | ホームと活動報告を読む、回答用の URL から日程調整に答える |
| メンバー（member） | 予定を見る・出欠を答える、日程調整を作る・答える、曲の候補を出す・投票する・担当に入る、コメント、いいね、自分のプロフィール |
| 管理者（admin） | 上に加えて、練習・ライブ・活動報告の作成と編集、日程の確定、曲の投票を作る・決める、集金の表を作る・「受け取った」を付ける |
| サイト管理者（site_admin） | 上に加えて、メンバーの役割変更と削除 |

## 技術スタック

- Next.js 16（App Router）/ React 19 / TypeScript 5 / Tailwind CSS v4
- 認証: NextAuth v5（Google、メール + パスワード）
- データベース: PostgreSQL + Prisma 5（本番は Supabase）
- 写真: Supabase Storage、動画: Cloudflare R2、メール: Resend
- テスト: Jest（単体・結合）、Playwright（E2E）
- デプロイ: Vercel（`main` ブランチが本番）

## 手元で動かす

本番のデータベースや保存先には**つながずに**、すべて手元で動かせます。

必要なもの: [Node.js](https://nodejs.org/) 22 以上、[PostgreSQL](https://www.postgresql.org/download/) 15 以上（手元で起動しておく）

Docker があるなら、PostgreSQL は次の1行で用意できます。見本の設定のままつながります。

```bash
docker run -d --name keion-db -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
```

```bash
# 1. 依存パッケージ
npm install

# 2. 環境変数（見本は、手元のデータベースと保存先の代役を指している）
cp .env.example .env.local
#    DATABASE_URL / DIRECT_URL を、手元の PostgreSQL に合わせて書き換える
#    Prisma のコマンドは .env を読むので、同じ内容を .env にも置く
cp .env.local .env

# 3. テーブルを作る（接続先が localhost であることを確かめてから）
npx prisma db push

# 4. 写真・動画の保存先の代役を起動する（別のターミナルで）
npm run dev:storage

# 5. 初期データを入れる（ローカル以外のデータベースには実行できない）
npm run dev:seed

# 6. 起動
npm run dev
```

http://localhost:3000 を開きます。初期データのログイン情報（パスワードは全員 `password123`）:

| メールアドレス | 役割 |
| --- | --- |
| `admin@example.com` | サイト管理者 |
| `admin-role@example.com` | 管理者 |
| `test@example.com` | メンバー |

メール（確認メール・パスワード再設定）は送られず、リンクが開発サーバーの出力に表示されます。

## 開発に参加する

部員が直しているサイトです。招待は要りません。フォークして PR を送ってください。
進め方と必ず守ることは [`CONTRIBUTING.md`](CONTRIBUTING.md) にあります。

不具合や要望は [issue](https://github.com/shuhei0720/keion-circle-site/issues/new/choose) へ。ほかの人の情報が見える、権限が無いのに操作できるといった安全の問題は、issue に書かず [`SECURITY.md`](SECURITY.md) の手順で知らせてください。

## コマンド

| コマンド | 内容 |
| --- | --- |
| `npm run dev` | 開発サーバー |
| `npm run dev:storage` | 写真・動画の保存先と、曲の検索と、スタジオの空きと、スマホの通知の配信元の代役（写真と動画は `.dev-storage/` に保存。通知・曲名の候補・スタジオの空きを試すときは、`.env.example` の `PUSH_DEV_ENDPOINT`・`MUSIC_DEV_ENDPOINT`・`STUDIO_DEV_ENDPOINT` を有効にする） |
| `npm run dev:ai` | 「AIに頼む」の代役（決まった言い方にだけ答える。`.env.example` の2行を有効にして使う） |
| `npm run dev:seed` | 初期データの投入（ローカル専用。既存の内容を消して入れ直す） |
| `npm run guide:record` | 使い方のページ（`/guide`）と、ログインしていない人のトップの動画（`public/guide-clips/`）を撮り直す。撮影専用のデータベースの中身は消える。準備（ffmpeg など）は `scripts/record-guide.js` の先頭を見る。「iPhone のホーム画面に追加する」だけは別で、`scripts/iphone/install-clip.js` の先頭を見る |
| `npm run lint` / `npx tsc --noEmit` | リント / 型チェック |
| `npm run test:unit` | 単体テスト（カバレッジつき）。`npm test` は終了しない watch モード |
| `npm run test:integration` | 結合テスト（ローカルのデータベースを使う） |
| `npm run test:e2e` | E2E テスト（ローカルのデータベースと、保存先・AI の代役を使う） |
| `npm run build` / `npm run start` | 本番用ビルド / その起動 |
| `node scripts/restore-backup.js <ファイル>` | バックアップから、消えた行を戻す（既定では数えるだけ） |

テストとスクリプトは、接続先が `localhost` でないと止まります（`scripts/lib/assert-local-database.js`）。

## ディレクトリ構成

```
src/
├── app/                  ルーティング。page.tsx（画面）と api/**/route.ts（URL で直接呼ばれる受け口）
├── features/<機能>/       機能ごとのコード
│   ├── *.logic.ts        純粋関数（判定・集計・入力の検証）
│   ├── *.repository.ts   データベースの読み書き
│   ├── *.service.ts      業務の手順と認可
│   ├── *.actions.ts      画面からの更新の受け口（Server Actions）
│   └── components/       その機能の画面部品
├── components/           機能をまたぐ画面部品
└── lib/                  機能をまたぐ基盤（認証・日時・ログ・保存先）
prisma/                   スキーマと、本番に適用する SQL（prisma/sql/）
e2e/                      E2E テスト
scripts/                  開発用・運用用のスクリプト
docs/                     要件定義・開発ルール・大きな決定の記録・本番適用の手順
```

機能: `auth`（登録・ログイン）、`home`（ホームの「やること」）、`polls`（日程調整）、`studios`（スタジオの空き）、`schedule`（予定・出欠・準備の担当）、`songs`（曲の投票）、`fees`（集金）、
`posts`（活動報告）、`media`（写真・動画）、`members`（メンバー）、`youtube`（部のチャンネルとの接続）、
`assistant`（AIに頼む）、`backup`（自動バックアップ）、`shell`（全体の枠とサイドバー）

## 知っておくこと

- **予定の日時**は「日本時刻の数字を、そのまま UTC として保存」しています。読み書きと表示は必ず `src/lib/wallclock.ts` を通します
- **認可**は `*.service.ts` で行います。画面でボタンを隠すだけにしません
- **データベースの変更**は追加だけにします（テーブルや列を消さない・名前を変えない）。本番への適用は人が行います
- **見た目**は、明るい背景に元のサイトの紫紺を帯と目印に残した配色が標準で、フッターのボタンから元のサイトに近い紫の配色にも切り替えられます。操作への返事として、短い動きを付けています（題名の弦がページの移動中に震える、選んだ印がすべって移る、写真がその場で広がるなど）。ログインすると、題名の帯で音の波が動き続けます。端末の「動きを減らす」設定の人には、動きを出しません（音の波は、止まった形で出ます）

## 「AIに頼む」を使えるようにする

ふつうの言葉で頼むと、予定・日程調整・出欠・曲の投票・集金・活動報告の操作を代わりに行う機能です。頼んだ人の権限でできることだけを行い、
ほかの人に影響する操作は、内容を見せて「実行する」が押されてから行います。

1. [Claude Console](https://platform.claude.com/) で API キーを作り、1か月の利用上限を決めて、残高の自動追加を切っておく
2. Vercel の Settings → Environment Variables に `ANTHROPIC_API_KEY` を設定して、再デプロイする

設定しない間は、この機能だけが隠れます。使った分だけ料金がかかります（5時間ごとと1週間ごとの上限があります。金額は `src/features/assistant/usage.logic.ts`）。
サイト全体の1週間の上限に達すると、全員が使えなくなります。すぐ戻すには、データベースの `RateLimit` の表で `assistant-site-week:` から始まる行を消します。
やり取りはデータベースに保存しませんが、提供元（Anthropic）には一定の期間（30日程度）保存されます。

## 自動バックアップ

毎日 朝4時台に、データベースの内容を Cloudflare R2 の非公開バケットへ保存します。設定は要りません（動画と同じ R2 を使います）。状態は、サイト管理者で「管理メニュー → バックアップ」を開くと確かめられます。
復元の方法は [`docs/dbrestore/README.md`](docs/dbrestore/README.md)。

## 本番への反映

`main` へのマージで Vercel が自動でデプロイします。データベースの変更を伴うときは、先に手順書に沿って適用します。
サーバーの処理は、データベース（Supabase の東京）と同じ地域で動かします（`vercel.json` の `regions`）。離れていると、問い合わせのたびに往復の時間がかかり、画面が数秒遅くなります。

- 2026年12月のリニューアル: [`docs/release/2026-12-renewal.md`](docs/release/2026-12-renewal.md)

## 文書

| 文書 | 内容 |
| --- | --- |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | 開発に参加するときの決まり（はじめ方、作業の流れ） |
| [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) | やりとりの約束 |
| [`SECURITY.md`](SECURITY.md) | 安全の決まり（入れてはいけないもの、見つけたとき・漏らしたとき） |
| [`docs/maintainers.md`](docs/maintainers.md) | メンテナーの手引き（`main` の保護、PR の受け取り方、鍵の作り直し） |
| [`AGENTS.md`](AGENTS.md) | AI コーディングエージェント向けの地図 |
| [`docs/development-flow.md`](docs/development-flow.md) | 開発の進め方（要件 → プラン → テスト → 実装 → レビュー） |
| [`docs/rules/`](docs/rules/) | 開発ルール（構成・書き方・ログ・テスト・データベース・レビュー） |
| [`docs/requirements/`](docs/requirements/) | 要件定義（いまのサイトがどう動くか） |
| [`docs/adr/`](docs/adr/README.md) | 大きな決定の記録（何を決めたか、なぜか、やめた案） |
| [`.claude/plans/`](.claude/plans/) | 作業中のプラン（PR を出すときに消す） |
| [`docs/dbrestore/`](docs/dbrestore/) | バックアップと復元 |
| [`docs/release/`](docs/release/) | 本番への適用手順 |

## ライセンス

コードと文書は [MIT License](LICENSE) です。直して使っても、配っても構いません。

次のものは対象外です。使うときは、部の了承が要ります。

- 人や部の活動が写っている写真（リポジトリには入れず、写真の保存先に置く。昔の履歴に残っているものも対象外）
- 部の名前とアイコン（`public/icon*.png`、`public/icon.svg`、`public/apple-touch-icon.png`、`src/app/favicon.ico`）

題名の文字（`src/app/fonts/`）は Dela Gothic One で、[SIL Open Font License](src/app/fonts/OFL.txt) です。
