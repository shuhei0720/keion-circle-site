# プラン: iPhone のホーム画面に追加する動画を付ける

- 状態: 承認済み（依頼者が 2026-12-28 に「使い方がどこかに iPhone のホーム画面に追加するやつの動画がない」と指摘し、はじめの設定にも出すと返事。撮れた動画を見せてから本番に出す）
- 元資料: 依頼者の要望、プラン052（使い方の動画）、プラン041（はじめの設定）

## 1. 概要

iPhone のホーム画面にサイトを追加する操作を、本物の iPhone の画面で撮り、使い方のページに載せる。登録した直後の「はじめの設定」にも、iPhone の人にだけ同じ動画を出す。

## 2. 背景

iPhone は、ホーム画面に追加しないと通知を受け取れない。操作は Safari の側にあり、ボタンの場所も分かりにくい。使い方には文が1行あるだけで、動画が無い。プラン052 では「iPhone の側の画面はサイトの外なので撮らない」と決めたが、いちばん迷う所なので、撮ることに変える。

受け入れの基準: 使い方の動画のとおりに操作すると、iPhone のホーム画面に「BOLD軽音」ができる。

## 3. 詳細設計

- `src/features/guide/guide.content.ts` — 項目「iPhone のホーム画面に追加する」（`install`）を、「登録する」の次に足す。「登録する」「スマホの通知を受け取る」の中の同じ説明は、短くしてここを指す
- `src/features/guide/components/InstallClip.tsx` — 新規。はじめの設定に置く、同じ動画
- `src/features/members/components/PushHelp.tsx` — 「ホーム画面に追加」が見当たらないときの説明を、いまの iPhone の画面（「表示を増やす」）に合わせる
- `src/features/members/components/DeviceSetup.tsx` — iPhone で、ホーム画面に追加していないときだけ、手順の下に動画を出す
- `scripts/iphone/record-install.js` — 新規。シミュレータの Safari を動かし、画面ごと録画する。押した場所と時刻も書き出す
- `scripts/iphone/https.js` — 新規。手元のサイトを、本物と同じ住所で開くための中継
- `scripts/iphone/driver.js` — iPhone の言葉を日本語にできるようにする。ページを開いて、入力できるようになるまで待つ `open` を足す（`scripts/iphone/site.js` にあった待ち方を移す）
- `.github/workflows/iphone.yml` — 手動で起動するときに、録画を選べるようにする
- `scripts/iphone/install-clip.js` — 新規。録画から待ち時間を抜き、押す所に印を付け、ほかの動画と同じ大きさに切り出す
- `.gitignore` — 録画の元と、中継に使う鍵を外す
- `scripts/lib/save-clip.js` — 新規。動画の書き出しを `scripts/record-guide.js` から移し、両方で使う
- `public/guide-clips/install.*`・`src/features/guide/clips.json` — 撮った動画

データベースの変更: なし

判断済みの論点:

- 撮るのは GitHub の Mac の中のシミュレータ。見本のデータだけを入れたサイトを、その Mac の中で動かす。本番のサイトには接続しない
- 住所の欄に `localhost` と出ると、見る人が迷う。Mac の中だけで、本物の住所を手元のサイトに向ける。向いていなければ、撮らずに止める
- 画面の全体を縮めると、文字が読めない。全体の3/4ほどを、押す所が入る高さで切り出す
- 押した瞬間は、人が録画を見て秒で渡す。シミュレータの録画の時計は、実際の時刻と不規則にずれるので、押した時刻の記録からは決められない
- iPad にも同じ手順と動画を出す（手順の文は、前から iPad にも出ている）。ボタンの場所は違うが、押すものの名前は同じ
- Android は撮らない。サイトの中のボタン（「ホーム画面に追加」）で済む

## 4. テスト影響範囲

- `src/features/guide/__tests__/` — どの項目にも動画があることと、手順の番号を確かめている。そのまま使う
- `scripts/iphone/site.js` — `open` の移動は、iPhone の自動テスト（`.github/workflows/iphone.yml`）で確かめる
- `scripts/record-guide.js` — 書き出しの移動は、既存の動画を1本撮り直して確かめる（撮ったものは使わない）

## 5. 新規テストケース

- E2E（`e2e/start.spec.ts`）: iPhone の Safari で「はじめの設定」を開くと、動画が出る。Android と、追加したあとの iPhone では出ない
- 使い方の項目には、上の試しがそのまま効く

## 6. 実装順

1. 録画の台本とワークフロー → 2. 録画 → 3. 動画への変換と文 → 4. 依頼者に見せる → 5. PR

## 7. コミット前テスト実行

- `npm run lint`・`npx tsc --noEmit`・`npx jest --coverage=false src/features/guide`・`npm run build`・`e2e/guide.spec.ts`・`e2e/start.spec.ts`・`e2e/push.spec.ts`

## 8. スコープ外

- 通知を許可する画面と、Google のログインの画面
