---
paths:
  - "src/**"
---

# architecture

## 構造（どこに何を置くか）

```
src/
├── app/                              # ルーティングだけを置く。ロジックを書かない
│   ├── **/page.tsx                   # 画面の組み立て。service から読み、features のコンポーネントを並べるだけ
│   └── api/**/route.ts               # URL で直接呼ばれる受け口だけ（下の「受け口」を参照）
├── features/<機能名>/                 # ロジックの本体。機能単位で区切る
│   ├── <機能名>.actions.ts            # 画面からの更新の受け口（Server Actions）。ロジックを書かない
│   ├── <機能名>.service.ts            # ユースケース（業務の手順・認可の判断）
│   ├── <機能名>.repository.ts         # Prisma によるデータベースの読み書き
│   ├── <機能名>.logic.ts              # 純粋関数（判定・集計・変換・入力の検証）
│   ├── <機能名>.types.ts              # 型定義
│   └── components/                   # その機能専用の UI
├── components/                       # 機能横断の UI 部品のみ（アバター、コメント欄、送信ボタンなど）
└── lib/                              # 機能横断の基盤のみ（auth、session、authorize、roles、prisma、wallclock、logging、保存先）
```

迷ったらこの順で問う：

1. 特定機能の業務ロジック → `features/<機能名>/`
2. どの機能にも属さない基盤 → `lib/`
3. 複数機能で共有したい処理 → 安易に共通化せず、まず各機能に置く

絵は使う機能のフォルダに置いて `import` する。人が写った写真と動画はリポジトリに入れず、保存先（写真は Supabase Storage、動画は R2）に置いて URL で出す（例: `TopHeader.tsx`）。置くのはメンテナー。動画は `import` できないので `public/` に置き、差し替えたら URL が変わるように、中身から作った印を付ける（例: `src/features/guide/clips.json`）。

## 1ファイル1責務

- ファイルの担当を一文で言えること。「日程調整の回答集計」は合格、「ライブまわりの処理いろいろ」は失格
- ファイルが肥大したら、責務の境界で割る。300 行を超えたら分割を検討する
- `page.tsx` に、データ取得・状態管理・フォーム・一覧・モーダルをまとめて書かない

## 機能境界

- 他機能のテーブルへ直接クエリしない。所有機能の service 関数を経由する
  （例：ライブの報告作成が投稿を作るときは post の関数を呼ぶ）
- 受け口（`*.actions.ts` と `route.ts`）に業務ロジック・クエリを直書きしない。やることは次の4つだけにする
  1. セッションの取得
  2. 入力の取り出しと検証
  3. service の関数を1つ呼ぶ
  4. 結果を返す（画面の再検証・移動、または HTTP レスポンス）
- 画面からの更新は、フォーム + Server Action（`src/features/<機能名>/<機能名>.actions.ts`）で受ける
- `route.ts` を作るのは、URL で直接呼ばれるものだけ：NextAuth、メール確認リンク、アップロード（`/api/media/*`、`/api/youtube/uploads`、サムネの画像 `/api/youtube/thumbnails/<動画>`）、YouTube とつなぐときの戻り先（`/api/youtube/callback`）、
  カレンダー用ファイル（`/api/schedule/ics`）、カレンダーアプリが読みに来る予定（`/api/schedule/calendar/<鍵>.ics`。ログインなしで読めるので、題名・日時・場所と予定のページの URL のほかは載せない）、曲の検索とスタジオの空き（`/api/songs/suggest`、`/api/youtube/search`、`/api/studios/openings`。Server Action は1つずつ順に流れるので、入力の途中に聞くと、保存を待たせるため）、返事を少しずつ流す AI アシスタント（`/api/assistant`）、定時実行（`/api/cron/*`。だれでも呼べるので、何度呼ばれても困らない作りにし、中身を返さない）。画面の更新のために `route.ts` を増やさない
- メール送信や、保存先のファイルの片付けなど、利用者を待たせなくてよい処理は `after()` に回す
- barrel export（`index.ts` への集約・再エクスポート）禁止。実ファイルへ直接 import する
- `new PrismaClient()` を書いてよいのは `src/lib/prisma.ts` だけ

## 認可

- 認可は service で行う。データを変更する service の関数は、第1引数に操作する人（`Actor = { id, role, name }`、`src/lib/session.ts`）を受け取り、
  許されない操作は `ForbiddenError` を投げる（`src/lib/authorize.ts` の `assertAdmin` など）
- ログインしていない人が使う操作（日程調整の回答用のリンクなど）は、Actor の代わりに、リンクの鍵を service で確かめる。保存には回数の上限を付ける
- 本人のデータだけを操作できる処理（コメント削除など）は、対象行の所有者と Actor を照合する
- ロールの判定は `src/lib/roles.ts` の関数を使う。`role === 'admin'` のような文字列比較を各所に直書きしない（画面の出し分けも同じ）
- 画面でボタンを隠すだけでは認可にならない。必ず service でも拒否する
- ログインが必要な画面は、`page.tsx` の先頭で `requireUser()` / `requireAdminUser()`（`src/lib/session.ts`）を呼ぶ

## クライアントへ返すデータ

- `User` を `include: { user: true }` で丸ごと取らない。`select` で列を限定する（`password` ハッシュを取り回さない）
- エラーレスポンスに例外メッセージやスタックトレースを載せない。利用者向けの文言だけを返し、詳細はログへ出す
- 外のサービスに送る内容や、ブラウザ・データベースに残す個人の情報を増やした・減らしたら、同じ PR でプライバシーポリシー（`src/app/privacy/page.tsx`）を直し、いちばん下の改定日に、変えた所を書き足す

## 画面（React / Next.js）

- `page.tsx` は原則 Server Component にする（送る JavaScript が少なくて済み、スマホで速い）。`'use client'` は操作を受ける末端のコンポーネントだけに付ける
- 一覧の初期表示はサーバーで取得して描画する。表示後に `fetch` して読み込み中を出す作りにしない
- `dangerouslySetInnerHTML` 禁止。利用者が入力した文字列を HTML として描画しない（本文は `src/components/RichText.tsx` で描く）
- 一覧の項目・詳細・フォームは別ファイルに分ける。個別の URL を持つべき画面（詳細・編集）は一覧に埋め込まず、ルートを分ける
- クライアント部品から、サーバー専用のファイル（`@/lib/action`、`*.service.ts`、`*.repository.ts`）を import しない。
  フォームの状態の型は `@/lib/form-state` から取る
- 同じページの中へ飛ぶだけのリンクは、`Link` ではなく `<a href="#…">` で書く（`Link` だと、キーボードで飛んだあとの Tab が、元のリンクから続く）。「戻る」の補いは `useSamePageLinks.ts` がする。
  本文も変わるもの（日程調整の `?edit=…#answer`）は `Link` にする
- 画面のボタンの名前・手順・できることを変えたら、同じ PR で次も合わせる。催促の相手のような判定は `*.logic.ts` に1つだけ書き、画面と AI の道具の両方から呼ぶ
  - 「AIに頼む」の指示文と道具（`src/features/assistant/assistant.prompt.ts`・`tools/`）
  - 使い方の文（`src/features/guide/guide.content.ts`）と、動画を撮る台本（`scripts/lib/`）。手順を足し引きしたら `npm run guide:record` で撮り直す（撮り直さないと、動画の中の手順の印がずれる。テストでは気づけないことがある）
  - iPhone の台本（`scripts/iphone/site.js`）

## 日時

- 予定の日時（`ActivitySchedule.date`、`Event.date`、`PollOption.startsAt`、`Poll.deadline` と、予定・候補の `endsAt`）は、
  「日本時刻の数字を、そのまま UTC として保存」している（既存データの形。変えない。[ADR 0001](../adr/0001-wallclock-dates.md)）
- 読み書き・表示・「今日」「過ぎた」の判定は、必ず `src/lib/wallclock.ts` を通す。`toLocaleString` や `getHours` を直接使わない
- `createdAt` などの記録の時刻は本来の時刻。表示は `formatInstant` を使う
- 関数に渡す「いま」（`now`）は、必ず本来の時刻（`new Date()`）にする。予定との比較は `isPastDay` / `daysUntil` / `hasPassed` /
  `happenedWithinDays` に任せる（中で日本時刻へ直す）。呼び出し側で `instantToWallClock(new Date())` を渡さない
  （二重に9時間進み、15時以降に当日の予定が「終わった」扱いになる）

## 入力フォームとボタン

- 入力フォームは `useActionState` を直接使わず、`src/components/useFormAction.ts` の `useFormAction` を使う。
  入力エラーで戻ってきたときに、書いた内容が消えないようにするため（React は `<form action>` の処理が終わるたびに入力欄を元へ戻す）。
  通信が切れて返事が届かなかったときも、エラー画面に変えずにフォームの中で知らせる。結果（`FormState`）を返すボタンにも使う
- 欄が2つ以上あるか、文を書くフォームは、置く側（`*Pages.tsx` など）で `src/components/KeepInput.tsx` に包む。スマホが裏で画面を閉じて読み直しても、続きから入れられる（端末に1日残す）。
  React の状態で持つもの（増やした行など）は、`useKeptState` で続きに入れ、読んだ値は形を確かめてから使う。はじめの選択がほかの人の操作で変わる欄（いちばん集まれる日など）には `data-pinned` を付ける。「キャンセル」は `CancelLink` にする。
  URL に鍵が入るページでは、`page` に別の名前を渡す（鍵を端末に残さない）。
  パスワードの欄があるフォームは包まない。選んですぐ押すもの（曲の担当を1人足す欄など）も包まない。活動報告は、送り終えた写真と動画も残すので、別の仕組みを使う（`src/features/posts/unsaved-post.ts`）
- 欄の値を React の状態で持つときは、画面の準備のときに1度だけ、欄に入っている値を読む（例: `PlaceInput.tsx`）。遅い回線では準備の前に打てて、React はその分を取り込まない。
  準備が終わるまで欄を押せなくする形にはしない。テストは `e2e/helpers.ts` の `holdScripts` で書く
- フォームの隠し項目の名前を `id` にしない（`form.id` が置き換わり、押したボタンの値が送られなくなる）。対象の ID は `targetId` で送る
- ボタン1つで済む操作（出欠、いいね、削除、中止など）の Server Action は、`src/lib/action.ts` の `runButtonAction` で実行する。
  古い画面からの操作（すでに消された対象など）でエラー画面にせず、画面を最新にして終える。
  画面側は `<form action>` に直接渡さず、`src/components/ActionForm.tsx` で包む（通信が切れたときに、エラー画面に変わらないようにするため）
- 断る理由が、画面を新しくすれば同じ画面に見えるもの（もう候補にある、もう担当に入っている、など）は、service や logic で `OutdatedScreenError` を投げる（`actionError` が画面を新しくする。打った字は残る）。
  開いたときの値を送って照らし合わせる編集の保存（`baseVersion`）には使わない。打った字が残ったまま、その値だけが新しくなり、もう一度押すと、ほかの人の変更を消す（[ADR 0018](../adr/0018-keep-unsaved-input.md)）。
  準備の担当や代わりの出欠のように、値が変わると欄ごと作り直すもの（`key` に値を入れてあるもの）は、断ったあとに新しくしてよい。画面を新しくすると、書いている欄ごと消える場合（投票が終わった、候補が消された、など）にも使わない
- 保存や削除を送るボタンは `SubmitButton` を使う。続けて2回押した指が、同じ場所に入れ替わって出た別のボタンに当たっても、押したことにしない。
  押すと同じ場所に別のボタンが出るか、字が逆の操作に変わるもの（いいね、出欠など）を自前のボタンで作るときは、`src/components/double-tap.ts` の `isDoubleTap` と `useCountFromReply` を呼ぶ
- 確認を出すボタンは `SubmitButton` の `confirm` を使う。`window.confirm`・`window.alert` は使わない（iPhone では、何も出ずに押しても動かないボタンになることがある）。
  窓は HTML だけで開くので、画面を動かすプログラムが届いていなくても使える。文字を打つ欄のあるフォームで使うときは、1行の欄の Enter を止める（`src/components/ignore-enter.ts`）。
  窓を開かずに中の送信ボタンが押されたとき（欄の Enter でフォームを送るブラウザ）は、送らずに窓を開いて聞く。どちらも、画面を動かすプログラムが届いてから効く（届く前は、欄の Enter で確かめずに送られる）。
  プログラムからの確認と知らせは `src/components/ask.ts` を使う
- `ActionForm` と `useFormAction` には、Server Action をそのまま渡す。関数で包むと、画面を動かすプログラムが届くまで、押しても何も起きない（[ADR 0012](../adr/0012-works-before-scripts.md)）
- 複数人が同時に触ると壊れる更新は、service の事前確認だけに頼らず、書き込みの条件（`updateMany` の `where`）か行の確保（`FOR UPDATE`）で守る
  （例: 活動報告の更新は `updatedAt` が開いたときと同じ場合だけ、日程調整の確定・回答・編集と、曲の投票の票・候補・決定は行を押さえて順番に）。
  課題曲の担当の出入りと、集金の「受け取った」だけなら、編集の保存を断らない（[ADR 0018](../adr/0018-keep-unsaved-input.md)）

## 見た目

- 配色は2つある（`docs/requirements/2026-12-renewal.md` の 6章）。標準は明るい背景に紫紺の帯と角丸の枠、
  もう1つは元のサイトに近い紫の配色（`<html data-theme="purple">`）。見る人がフッターのボタンで切り替え、端末が覚える
  （`src/features/shell` の `ThemeSwitch` と `THEME_BOOT_SCRIPT`）
- 光る演出・ぼかし・グラデーションの文字・装飾アイコンを足さない。次の3つは、依頼による例外。文字を残したまま横に足すこと（楽器を選ぶ欄と、スタジオに電話するボタンを除く）や、ほかの文字の置きかえはしない
  - 担当の楽器: 画面では `src/components/InstrumentMark.tsx`、絵を入れられない所（貼る文・選択肢・AI）では `src/lib/instruments.ts` を必ず通す
  - 場所（📍）・写真（📷）・動画（🎬）は `src/components/Mark.tsx`、一覧のコメントの数（💬）は `src/components/CommentCount.tsx` を通す。どちらも読み上げ用の言葉が付く
  - スタジオに電話するボタン（📞）は、文字（スマホは「電話」、パソコンは番号）を残して横に足す（`src/features/studios/components/StudioCard.tsx`）
- 動きは、操作への返事（押した・移った・変わった）としてだけ使う。スクロールに合わせて浮かび上がる演出や、止まらずに動きつづける飾りは足さない
  （使い方のページ・はじめの設定・ログインしていない人のトップに出す操作の動画は、説明の中身なので例外。画面に入っている間だけ動き、押すと止まる。題名の帯の音の波も、依頼による例外）
  - CSS の動きは `src/app/styles/motion.css` にまとめ、`prefers-reduced-motion: no-preference` の中に書く（読み込みが終わらないときの知らせ `.slow-note` は、待つために使っているだけなので例外）
  - JavaScript で動かすものは `motionAllowed()` か `transitionView()`（どちらも `src/lib/view-transition.ts`）を通す
  - 「変わったとき」の動きは `transition` で書く。`animation` は、表示しただけでも動いてしまう
  - 押した結果は、保存を待たずに `useOptimistic` で先に見せる（出欠・いいね）。失敗したら自動で元に戻る。
    `<form action>` で送ること（`onClick` だけだと、画面の準備が終わる前に押した分が消える）
- 色は `src/app/styles/colors.css` の変数（`--ink`・`--card`・`--link` など）を使う。色の値を画面や部品のクラスに直接書かない
  （直接書くと、片方の配色で読めなくなる）。変数を足すときは、2つの配色の両方に値を書く
- 一覧（`.line-list`）の行のどこを押しても開くようにするときは、題名のリンクに `row-link` を付ける。行を `<a>` で包まない・`onClick` を付けない（読み上げ、キーボード、新しいタブで開く操作が崩れる）。
  出欠のボタンが並ぶ予定の行（`ScheduleRow`）には付けない（ボタンを少し外しただけで、ページが移る）
- スタイルは `src/app/styles/`（役割ごとにファイルを分け、`src/app/globals.css` が順番に読み込む）の部品クラス（`.entry`、`.form-table`、`.grid-table`、`.btn`、`.note` など）を使う。
  色や余白を画面ごとに書き足さない

## 画面の言葉

部員が自分たちのサイトに書く言葉にする。画面・エラー・メール・コピーして貼る文面・AI の返事のすべてに当てはまる。

- 短く、そっけなく書く。見れば分かること、押せば分かることは書かない
- 状態は名詞で言う（「まだ答えていません」ではなく「未回答」。「いま、やることはありません」ではなく「特になし」）
- 次の言葉は使わない: 「〜するだけ」「すぐに」「かんたん」「大丈夫です」「安心」「いつでも」「何度でも」「おすすめ」「ようこそ」「みんなの」「あなたの」「はじめての方」
- キャッチコピー、呼びかけ、句点で止める決め文句を書かない
- 読点は1文に1つまで。つなげずに文を分ける。1文で済む案内を2文にしない
- 失敗したときは「何ができなかったか」と「どうすればよいか」だけを書く（例: 保存できませんでした。通信状態を確認してやり直してください。）
- 取り返しのつかない操作（削除・公開・メールが届く操作）の注意は、短くても必ず書く

## 副作用の分離（Functional Core / Imperative Shell）

- 業務判断・計算・変換は純粋関数に集める（`<機能名>.logic.ts`）
- DB の読み書き・外部 API・時刻・乱数・環境変数の参照は外側（service / repository）に置き、logic が返した結果を実行するだけに近づける
- 狙いは、複雑なロジックを外部依存なしでテストできる形にすること。現在時刻は引数で渡す

## 既知の乖離（解消したらこの節から消す）

- 予定の存在確認・見出しの取得など、ほかの機能のための読み取り関数が `schedule.service.ts` に増えている。300 行を超える前に、
  「ほかの機能から呼ばれる読み取り」を別ファイルへ分ける
- 予定と集金の催促の文面を「だれに出すか」の判定が、画面（`ScheduleDetailView.tsx`・`FeePages.tsx`）と AI の道具（`share.tools.ts`）の2か所にある。いまは同じ結果になる
- `after()` に回した処理（お知らせメール、保存先の片付け）は、失敗してもやり直さない（記録だけ残る）
