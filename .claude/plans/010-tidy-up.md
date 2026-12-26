# プラン: リポジトリ全体の整理

- 状態: 実装中
- 元資料: 依頼者の指示（全体を見直して、リポジトリをきれいにリファクタリングする）。進め方は `docs/development-flow.md` のステップ 8

## 1. 概要

動きと見た目を変えずに、使っていないものを消し、重なりをまとめ、大きすぎるファイルを分ける。
部員がはじめて読むときに、どこに何があるか迷わないようにする。

## 2. 背景

ツール（knip・jscpd・import の循環を調べるスクリプト）と目視で、全体を調べた。
層の決まり（受け口 → service → repository）への違反、import の循環、他機能の repository の直接利用は無かった。
残っていたのは次の5つ。

## 3. 詳細設計

### 3.1 使っていないものを消す

- `public/` の `file.svg`・`globe.svg`・`grid.svg`・`next.svg`・`vercel.svg`・`window.svg` — どこからも使われていない（ひな形の画像と、以前のデザインの背景）
- `scripts/optimize-videos.js`・`scripts/lib/video-rules.js` とそのテスト — 「動画の管理」の「軽くする」「移す」で置き換えた
- 依存: `@testing-library/` の3つ・`@types/bcryptjs`（`bcryptjs` 3 に型が入っている）・`@auth/core`（`next-auth` が連れてくる）
- `jest.setup.js` の、使われていない代役。`.btn-on` の見た目。`src/lib/prisma.ts` の `export default`
- ファイルの中だけで使う定数・関数・型の `export`

### 3.2 重なりをまとめる

- `VideoLightener` と `VideoMover` — 1本ずつ順番に進める仕組みと、一覧の見た目が同じ。`useVideoJobs`（順番・中止・状態）と `VideoJobList`（一覧）に分ける
- `e2e/` の5つのファイルにある、手元のデータベースにつなぐ手順 — `e2e/database.ts` の `withDatabase` にまとめる

### 3.3 大きいファイルを分ける（300行が目安）

- `src/app/globals.css`（1189行）と、並んでいた5つの CSS — `src/app/styles/` に役割ごとに分けて集め、`globals.css` はそれを順番に読み込むだけにする。
  並び順は変えない。ビルド後の CSS が同じになることを確かめる
- `src/features/assistant/tools/poll.tools.ts`・`schedule.tools.ts` — 調べる・答える道具と、確認してから書き込む道具（`poll-write.tools.ts`・`schedule-write.tools.ts`）に分ける。
  AI に渡す説明と並びは変えない
- `src/features/media/upload/video-upload.ts` — 静止画と大きさの取り出しを `video-poster.ts` に分ける

### 3.4 紛らわしい名前を直す

- `src/features/schedule/youtube.service.ts`（曲名から動画を探す）→ `song-search.service.ts`（`features/youtube` は部のチャンネルとの接続で、別のもの）

### 3.5 古くなった説明を直す

- `README.md`・`docs/` の、消したもの・足りない機能の説明

データベースの変更: なし

判断済みの論点:

- `docs/textbook/`・`docs/archive/`・`public/hero-bg.jpg`・`scripts/restore-encrypted-backup.sh`（以前のバックアップを戻す道具）は消さない。
  以前からある資料・写真・道具なので、消すかどうかは依頼者が決める
- 画面ごとの短い `style`（余白など）は、まとめて書き換えない。差分だけが増え、読みやすさはほとんど変わらない

## 4. テスト影響範囲

既存のテストは、消した `video-rules` のものを除いて、内容を変えない（import の場所だけ直す）。

## 5. 新規テストケース

なし。動きが変わらないことを、既存の単体・結合・E2E と、ビルド後の CSS の比較で確かめる。

## 6. 実装順

3.1 → 3.5 の順に、区切りごとに型チェックと関係するテストを流す。最後に全部のテストと、差分のレビュー。

## 7. スコープ外

- 機能・見た目・文言の変更
- 依存パッケージの版を上げること
