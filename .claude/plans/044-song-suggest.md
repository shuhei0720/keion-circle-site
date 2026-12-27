# プラン: 曲名を途中まで打つと候補が出て、押すと残りの欄も埋まる

- 状態: 承認済み（依頼者が 2026-12-27 に「曲名を適当にいれたらキーワードで提案するようにして欲しい。それを押したら全部自動で入るようにして欲しい」と依頼）
- 元資料: なし

## 1. 概要

曲の投票の「候補を出す」と、ライブの「課題曲」で、曲名を打つと候補が出る。押すと、曲名・アーティスト・曲の長さ・動画の URL が入る。

## 2. 背景

いまは曲名・アーティスト・長さを手で打ち、動画は「曲名で探す」を別に押している。スマホで1曲ごとに打つのは手間がかかる。

受け入れの基準:

- ひらがなの途中（「かるま」）でも候補が出る。漢字に変換する前でも出る
- 候補を1回押すと、曲名・アーティスト・長さ・動画が入る。あとは「候補に足す」を押すだけになる
- どの動画が入ったかが題名で分かり、ほかの動画に替えられる
- 候補を出せないとき（外部のサービスの不調など）も、いままでどおり手で入力できる

## 3. 詳細設計

変更するファイル:

- `src/features/schedule/song-suggest.logic.ts` — 新規。返ってきた曲から、カラオケやオルゴールを除き、同じ曲をまとめる（純粋関数）
- `src/features/schedule/song-suggest.service.ts` — 新規。Apple の曲の検索（iTunes Search API）に聞く
- `src/app/api/songs/suggest/route.ts` — 新規。打っている途中に聞く受け口
- `src/features/schedule/components/SongTitleInput.tsx`・`song-suggest.client.ts` — 新規。曲名の欄と候補の一覧
- `src/features/schedule/song-search.service.ts` — 動画を5件まで、題名つきで返す。鍵が無いときは、つないである部のチャンネルの鍵で探す
- `src/lib/youtube-api.ts` — 動画の検索を足す
- `src/app/api/youtube/search/route.ts`・`src/features/youtube/search.client.ts`・`youtube.types.ts`・`components/useVideoSearch.ts`・`components/VideoUrlInput.tsx`・`components/VideoSearchNotice.tsx`・`components/FoundVideos.tsx` — 見つかった動画の題名と、替える欄
- `src/features/songs/components/CandidateForm.tsx`・`src/features/schedule/components/SongsEditor.tsx`・`SongFields.tsx`（1曲分を分けた） — 使う側
- `src/features/assistant/tools/general.tools.ts` — 返り値の形に合わせる
- `scripts/lib/dev-music.js`・`dev-youtube.js`・`dev-storage.js` — 代役
- `vercel.json` — 画面が要らなくなった候補を、サーバーでも聞き直さない（切断を伝える設定）
- `src/app/styles/songs.css`・`src/features/guide/guide.content.ts`・`src/features/youtube/components/YouTubeConnection.tsx`
- `src/app/privacy/page.tsx`・`README.md`・`AGENTS.md`・`docs/rules/testing.md`・`docs/release/2026-12-youtube.md`・`docs/rules/architecture.md`・`docs/requirements/2026-12-renewal.md`・`docs/maintainers.md`・`.env.example`・`ci.yml`・`iphone.yml`

データベースの変更: なし

判断済みの論点:

- 打つたびの候補は YouTube ではなく Apple の曲の検索から出す。YouTube の検索は1日100回までで、打つたびに使うとすぐ尽きる。動画の題名からは、曲名・アーティスト・長さをきれいに取り出せない。YouTube は、候補を押したときに1回だけ使う
- ブラウザから直接ではなく、サーバーから聞く。iPhone の Safari から聞くと、Apple がミュージックのアプリへ飛ばす答えを返す
- Apple の検索は、混んでいると断る（403）ことがある。間をおいて2回まで聞き直し、だめなら候補を出さずに記録だけ残す（`log.warn`）。手で入力できるので、画面では知らせない
- Apple からもらって使うのは、曲名・アーティスト・長さの文字だけ（カラオケなどを除く判定には、アルバム名も見る）。ジャケットの絵と試聴は使わない（使うには、Apple の店へのリンクなどの決まりがある）
- 同じ言葉の答えは1日使い回す（Next.js の fetch の保存）。1人1日500回まで
- YouTube の検索は、アップロードとは別の枠になった（YouTube の公式の説明）。1日の上限を、1人50回・サイト全体90回に上げる
- 歌詞の URL とひとことは入れない。歌詞のページを正しく選べる仕組みが無い
- 動画を探している間に「候補に足す」「登録する」を押したら、ブラウザの入力の確かめで止める。動画の無いまま保存してしまうのを防ぐ。曲名か URL を打ち直すか、10秒返事が無ければ、探すのをやめる
- 鍵が切れている・設定が違うなどで探せないときは、YouTube の検索結果へのリンクを出す

## 4. テスト影響範囲

- `song-search.service.integration.test.ts` — 返り値と上限
- `e2e/songs.spec.ts`「候補の入力」、`e2e/schedule.spec.ts`「課題曲の動画」— 検索の返り値の形、探している間のボタン

## 5. 新規テストケース

単体（Jest）:

- カラオケ・オルゴールを除く。ライブ版や別のアルバムの同じ曲は1つにまとめ、元の版を残す。同じ題名の別のアーティストは残す
- 形のおかしい答えで落ちない

結合（Jest）:

- 1文字では聞かない。断られたら2回まで聞き直す。だめなら空を返す。上限を超えたら空を返す
- 鍵が無くチャンネルとつながっているときは、チャンネルの鍵で動画を探す

E2E（Playwright）:

- 曲名を打つと候補が出て、押すと曲名・アーティスト・長さ・動画が入り、そのまま足せる。動画を替えられる
- 続けて打ったとき、前の言葉の候補があとから出ない。足したあと・ほかの欄へ移ったあとは消える
- 課題曲でも同じように入る

iPhone のシミュレータ（`scripts/iphone/site.js`）:

- キーボードを出したまま、候補を1回押すと入る

## 6. 実装順

1. 候補の絞り込み → 検索 → 画面の順に、テストと一緒に作る
2. 使い方の動画（曲の投票）は、動画の作りを変えるプラン046 で撮り直す
3. 観点別レビュー3体を並列で走らせ、P0/P1 を修正

## 7. コミット前テスト実行

- `npm run lint` と `npx tsc --noEmit`、`npm run test:unit`・`npm run test:integration`
- `npx playwright test e2e/songs.spec.ts e2e/schedule.spec.ts e2e/youtube.spec.ts --project=chromium`

## 8. スコープ外

- 「まとめて貼る」で足した曲の動画を、自動で探すこと（1曲で1回ずつ、1日の枠を使う）
- 歌詞・楽譜の URL
