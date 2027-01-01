---
paths:
  - "src/**"
  - "e2e/**"
  - "scripts/**"
---

# 書き方

置き場所と層の分け方は `architecture.md`、テストは `testing.md`、ログは `logging.md`。ここには、それ以外の書き方だけを書く。
迷ったら、隣のファイルに合わせる。

## 機械が確かめること

`npm run lint` が見る。人のレビューでは指摘しない。

- 行末のセミコロンは付けない。文字列は `'` で囲む（中に `'` があるときと、JSX の属性は `"`）
- `any` を使わない（テストは除く）
- 使っていない変数を残さない（警告が出る）。使わない引数は `_` で始める

字下げは空白2つ、改行は LF。`.editorconfig` に書いてあるので、エディターが合わせる。

`npx eslint --fix <ファイル>` で、直せるものは自動で直る。
`eslint-disable` と `@ts-expect-error` は、1行だけに付ける。ファイル全体には付けない。`@ts-ignore` は使わない。

## 名前

- 識別子は英語、コメントと画面の文は日本語
- 部品のファイルは `PostForm.tsx`（部品と同じ名前）、フックは `useFormAction.ts`、機能のファイルは `posts.service.ts`（`<機能名>.<役割>.ts`）、それ以外は `rate-limit.ts` のように小文字とハイフン
- 何かをする関数は動詞で始める。値を作って返すだけの関数は名詞でよい（`monthLabel`、`schedulePath`）。はい・いいえを返すものは `is` / `has` / `can`

| 動詞 | 意味 |
| --- | --- |
| `find…` | データベースから読む（repository）。無ければ `null` か空の配列 |
| `list…` / `get…` | 一覧 / 1件を、見る人の権限に合わせて返す（service） |
| `parse…` | 外から来た値を確かめて、型の付いた値にする。フォームの入力は、だめなら `ValidationError` を投げる。それ以外は `null` か空の配列を返す |
| `format…` | 画面に出す文字列にする |
| `assert…` | 満たさなければ例外を投げる |

- 同じものは、いつも同じ英語で書く

| 画面の言葉 | コード |
| --- | --- |
| 日程調整 / 候補の日時 / 回答 | `poll` / `option` / `response`・`answer` |
| 登録していない人（日程調整の回答） | `guest` |
| 曲の投票 / 候補 / 票 / 担当 | `songPoll` / `candidate` / `vote` / `part` |
| 予定（練習とライブをまとめて） | `schedule` |
| 練習 / ライブ | `activity`（テーブルは `ActivitySchedule`） / `event` |
| 出欠 | `attendance` |
| 予定の準備 / その担当 | `task` / `assignee` |
| 活動報告 | `post` |
| メンバー / 参加者 | `member` / `participant` |

## TypeScript

- 型は `type` で書く。`interface` は、ライブラリの型を広げるときだけ（`src/types/next-auth.d.ts`）
- 外から来る値（フォーム、URL、API の応答）は `unknown` か `FormData` で受け、`*.logic.ts` の関数で確かめてから使う。`as` は、代役でも本物でも形が決まっている API の応答にだけ使い、無いかもしれない項目には `?` を付ける
- 外から来た、ホスト名を含みうる URL は、`new URL` や `URL.canParse` に渡す前に、`isTooLongUrl`（`src/lib/text.ts`）で長さを見る（長すぎるホスト名は、読むだけで時間がかかる）
- 決まった値の組を、選択肢や確認にも使うときは、`as const` の配列を1つ置いて型を作る（例: `ATTENDANCE_STATUSES`）
- 「無い」は `null` で表す

## 関数と import

- 外に出す関数は `export function` で書く。1行で済むものは `export const … = () =>` でもよい
- `export default` は、Next.js や Playwright が求めるファイル（`page.tsx`・`layout.tsx`・`global-setup.ts` など）だけ
- 引数が3つを超えたら、オブジェクトにまとめることを考える
- だめな場合を先に返し、入れ子を深くしない
- 同じ機能の中は `./` と `../`、ほかの機能と `lib` は `@/` から始める。`../../` は使わない

## コメント

- 日本語で、短く書く。何をしているかではなく、なぜそうするかを書く
- 名前だけで伝わらない関数・型には `/** … */` を1〜2行付ける
- 使わなくなったコードを、コメントにして残さない。履歴にある
- `TODO` を残さない。あとでやることは issue に書く

## 部品と見た目

- 部品には、表示に要る値だけを渡す。データベースの行をそのまま渡さない
- 押せるものは `<button>` か `<a>`、入力欄には `<label>` を付ける。画像には `alt` を書く
- 色・余白・動きは `architecture.md` の「見た目」、文は「画面の言葉」に従う

## パッケージ

- 足す前に issue で相談する。数十行で書けるものは、自分で書く
- `package-lock.json` も一緒にコミットする
- `package.json` に `engines` を足さない。Vercel は画面の設定よりこちらを使うので、本番の Node.js の版が変わる
