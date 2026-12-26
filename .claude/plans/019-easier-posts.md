# プラン: 活動報告を、書いている途中で失わず、早く仕上げられるようにする

- 状態: 実装済み
- 元資料: 依頼者の要望（全機能を、利用者の多いサービスと比べて直す）、`docs/requirements/2026-12-renewal.md` の 5.3

## 1. 概要

書きかけの報告を端末に残す。写真の1枚目を選べる。一覧からいいねできる。自動の下書きから、同じことが2回出る行を無くす。

## 2. 背景

| いまの困る所 | ほかのサービス |
| --- | --- |
| 書いている途中で Safari を閉じたり、写真を選んでいる間にページが読み込み直されたりすると、題名・本文・送り終えた写真がすべて消える。最後の「公開する」まで何も残らない | note・はてなブログ・Google ドキュメントは、書いている途中も自動で残す |
| 一覧で大きく出るのは最初に送った写真。変えるには、全部外して送り直す | Instagram・LINE アルバムは、写真の順番や表紙を選べる |
| いいねは、報告を開かないと押せない | Instagram・BAND は、一覧で押せる |
| 予定から作る下書きに「参加: …」が入り、その下に「参加メンバー（6名）: …」も出る。「集合は10分前」のような予定の案内も本文に入り、公開の前に毎回消す | （このサイトの中の重なり） |

受け入れの基準:

- 題名と本文を書き、写真を送ってからページを読み込み直しても、続きから書ける。公開したあとに開いた新しい報告には、出ない
- 写真を外さずに、1枚目を変えられる
- 一覧で押したいいねが、個別ページにも出る。ログインしていない人には、これまでどおり数だけが出る
- 予定から作った下書きの本文に、参加した人の名前と、予定の内容が入らない（参加メンバーの欄には、これまでどおり入る）

## 3. 詳細設計

変更するファイル:

- `src/features/posts/unsaved-post.ts`（新規） — 書きかけを端末（`localStorage`）に残す・読む・消す
- `src/features/posts/components/useUnsavedPost.ts`（新規） — 報告の保存と、フォームの中身を読み取って残す時機
- `src/components/useFormAction.ts` — 保存できてほかのページへ移るときに、フォームへ知らせる
- `src/features/media/components/FileInput.tsx` — 「ページが読み込み直されました」の知らせを、書きかけを読み終えてから出す
- `src/features/posts/components/PostForm.tsx` — 残っていれば、その続きから始める。「書きかけの続きです」と「最初から書く」を出す
- `src/features/media/components/PhotoPicker.tsx`・`PickedPhotos.tsx`・`VideoPicker.tsx` — 1枚目を選ぶボタン。続きから始めたときに、まだ保存していない写真・動画を外したら、保存先からも消す
- `src/features/posts/posts.logic.ts` — 下書きの本文
- `src/features/posts/posts.repository.ts`・`posts.service.ts`・`posts.types.ts`・`components/PostEntry.tsx`・`src/app/posts/page.tsx`・`src/app/page.tsx` — 一覧のいいね
- `src/features/shell/components/SiteNav.tsx` — ログアウトで、書きかけも消す
- `src/app/posts/new/page.tsx`・`src/app/posts/[id]/edit/page.tsx` — フォームに利用者の ID を渡す
- `src/features/posts/components/LikeButton.tsx`・`src/app/styles/buttons.css` — 一覧に置くいいねの大きさ
- `src/features/media/discard-in-batches.ts`（新規） — 使わなかった写真・動画を20件ずつ消す。AI の画面（`discard-files.ts`）と同じ処理をまとめる
- `src/features/assistant/assistant.logic.ts`・`assistant.steps.ts`・`tools/post-write.tools.ts` — 名前を絵文字の途中で切らない。本文に参加者を書かないように AI へ伝える
- `src/features/schedule/components/SchedulePages.tsx`・`src/app/schedule/page.tsx` — 入力済みの項目の案内を、下書きの中身に合わせる
- `src/features/guide/guide.content.ts` — 手順の文

データベースの変更: なし

判断済みの論点:

- 書きかけはサーバーに保存しない。開いただけの報告が下書きの一覧に並ぶのを防ぐ。別の端末で続きを書きたいときは、これまでどおり「下書き保存」を押す
- 残っていれば、聞かずに続きから始める。「続きから書きますか」と聞くと、答える前に書いた分をどちらに残すかが決まらない
- 編集では、残したあとにほかの人が更新していたら、書きかけを使わない（保存しても、更新を上書きしないように断られる）
- 「キャンセル」を押したときは、消してよいかを聞いてから消す。残すと、やめた直しが次の編集に混ざる
- 写真は、1枚送り終えるたびに残す。全部を待つと、30枚の途中で画面が閉じたときに1枚も残らない
- 保存できたかは、サーバーの返事（報告のページへ移る指示）で見分ける。返事だけが届かなかったときは、保存できたか分からないので残す
- 同じ書きかけを2つのタブで開いているときは、片方でやめても、送った写真・動画を保存先から消さない（もう片方で公開できる）。ほかのタブで開いているかは Web Locks で調べ、調べられないブラウザでは消さない
- 2つのタブで書いた内容は混ぜない。最後に触ったタブの内容が残る
- 14日たった書きかけは使わない。同じ端末でほかの人が報告のフォームを開いたら、前の人の書きかけは消す
- 写真の順番を1枚ずつ入れ替える機能は作らない。一覧で大きく出る1枚目だけが選べれば足りる
- メンバーが公開後の報告に写真を足せるようにするかは、依頼者に聞いてから決める

## 4. テスト影響範囲

- `src/features/posts/__tests__/posts.logic.test.ts`・`report-flow.integration.test.ts` — 下書きの本文が変わる
- `e2e/schedule.spec.ts` — 予定から作った報告の本文を見ている試し

## 5. 新規テストケース

単体（Jest）:

- 残す・読む・消す。ほかの人・14日前・壊れた値・更新された報告では使わない
- 題名の自動作成が、絵文字の途中で切らない

結合（Jest）:

- 一覧の、見ている人がいいねしたか

E2E（Playwright。パソコンとスマホの幅）:

- 題名と本文を書き、写真を送って読み込み直すと、続きから書ける。公開したあと、新しい報告は空で始まる
- 「最初から書く」で空に戻る
- 写真を2枚送っている途中で読み込み直しても、送り終えた1枚が残る。選んでいる間に読み込み直されたことも知らせる
- ほかのタブで「最初から書く」を押しても、もとのタブで写真ごと公開できる
- 保存に失敗したら残る。送っている間にほかのページへ移っても、保存できたら消える
- 1枚目を変えて公開すると、一覧の大きい写真が変わる
- 一覧でいいねを押すと、個別ページにも出る

## 6. 実装順

1. 下書きの本文
2. 書きかけを残す
3. 1枚目を選ぶ
4. 一覧のいいね
5. レビュー（design-reviewer / edge-case-reviewer / security-reviewer）と直し

## 7. コミット前テスト実行

- `npm run lint`・`npx tsc --noEmit`・`npm run test:unit`・`npm run test:integration`・`npm run test:e2e`

## 8. スコープ外

- 予定・日程調整の書きかけ（入力が短く、失っても書き直しが軽い）
