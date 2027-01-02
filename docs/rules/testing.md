---
paths:
  - "e2e/**"
  - "**/__tests__/**"
  - "jest.config.*"
  - "jest.setup.*"
  - "playwright.config.*"
---

# 単体/結合/E2Eの切り分けと骨抜き禁止

## 種別と実行コマンド

| 種別 | ツール | 置き場所 | 実行 | 何を守るか |
| --- | --- | --- | --- | --- |
| 単体 | Jest | 対象ファイルの隣の `__tests__/<名前>.test.ts(x)` | `npx jest <パス>` / `npm run test:unit` | ロジックの境界値・異常系 |
| 結合 | Jest | 対象ファイルの隣の `__tests__/<名前>.integration.test.ts` | `npm run test:integration`（1ファイルだけなら、後ろに ` -- <パス>`） | service と DB をまたぐ制御フロー |
| E2E | Playwright | `e2e/<機能>.spec.ts` | `npm run test:e2e` | 主要フロー・認可・状態遷移 |

- `npm test` は watch モードで終了しない。エージェントと CI は使わない
- E2E を1ファイルだけ流すときは `npx playwright test e2e/<機能>.spec.ts --project=chromium`
- カバレッジの対象は、単体テストで守るもの（`*.logic.ts` と、外部に依存しない部品）だけ。`jest.config.js` の `collectCoverageFrom` に列挙している。
  純粋関数だけのファイルを `*.logic.ts` 以外の名前で作ったら、ここに足す。service・repository・画面は、結合テストと E2E で確かめる

## 接続先の確認（テストを流す前に必ず）

E2E と結合テストは、固定パスワードのユーザーを作り、テスト用のデータを書き込んで消す。本番 DB に向けて流してはいけない。

- テストは `localhost` の PostgreSQL にだけ接続する。`DATABASE_URL` のホストが `localhost` / `127.0.0.1` 以外なら実行しない
- この確認はコードにも入っている（`scripts/lib/assert-local-database.js`）。`e2e/global-setup.ts`・`e2e/global-teardown.ts`・
  `jest.integration.setup.js` が最初に呼び、ローカル以外なら例外で止まる。新しくテストの土台を足すときも必ず呼ぶ
- 環境変数が無いときに黙ってスキップせず、失敗させる

## 単体とE2Eの切り分け

E2E で検証する：

- ユーザーフローの完走（ログイン→操作→結果の確認）
- 認証・認可（権限のないロールで拒否される・表示が変わる）
- 複数画面や API をまたぐ整合動作、状態遷移（読み込み中→成功/エラー）
- 実 API との通信を含むフロー（モックしない）

単体で検証する：

- 純粋な計算・整形・バリデーション（外部 I/O なし）。`<機能名>.logic.ts` が主な対象
- E2E では網羅しにくい細かい分岐

中間（結合テスト）に落とす：

- DB をまたぐ制御フロー、`route.ts`・service の薄い制御
- E2E にするとモックが増えすぎて実装詳細に張り付くケース

## E2Eのシードデータ

E2E は、固定のシードデータを入れたデータベースに対して走らせる。シードの定義は `e2e/users.ts` の1か所に集約し、テスト内で独自のマジック値を作らない。

| キー（`E2E_USERS`） | メール | ロール | 用途 |
| --- | --- | --- | --- |
| `siteAdmin` | `admin@example.com` | site_admin | サイト管理者の操作 |
| `admin` | `admin-role@example.com` | admin | 管理者の操作（メンバーの管理は不可） |
| `member` | `test@example.com` | member | 一般メンバーの操作 |
| `member2` | `member2@example.com` | member | 2人目のメンバー（ほかの人からの見え方） |
| `roleTarget` | `role-target@example.com` | member | 役割を変えられる側（テスト内で元に戻す） |
| `profile` | `profile@example.com` | member | プロフィールを書き換えるテスト専用 |
| `unverified` | `unverified@example.com` | member（メール未確認） | 未確認ユーザーのログイン拒否 |

- 1回しか使えないもの（メールのリンク）と、1人あたりの回数に上限のある操作（日程調整の作成）を試すテストは、固定の利用者を使わず、
  テストの中で使い捨ての利用者を作る（`e2e/temp-users.ts` の `createLinkUser()`、`e2e/helpers.ts` の `loginAsNewMember(page)`）。
  CI はブラウザ3種類（Chrome・Firefox・Android に見立てた Chrome）を同じデータベースに流すので、使い回すと2つ目からと、失敗したときのやり直しが落ちる
- 同じ場所に入れ替わって出たボタンをすぐに押すときは、`e2e/helpers.ts` の `pressByKey` を使う（`click()` だと、続けて2回押したと見なされて、効かないことがある。`src/components/double-tap.ts`）。続けて2回押したときの動きは `tapAt` で確かめる
- ログインは `e2e/helpers.ts` の `loginAs(page, キー)`（または `loginAsMember` など）を使う。テスト内にメールアドレスやパスワードを直書きしない。
  2人目以降の利用者は `newPageAs(browser, キー)` で別のブラウザとして開く
- `test` は `e2e/test.ts` から読み込む。テストの中で開いた別の人の画面を、終わったら自動で閉じる（残すと、あとのテストの間も裏で動き続ける）
- 落ちたテストの報告には「返事の来ていない通信」が付く。始まってから何秒もたっているものがあれば、いっしょに出るサーバーとデータベースの様子で、どこで止まったかを見る。
  載るのは `page` の画面の通信だけ（`newPageAs` などで開いた画面の分は載らない）
- はじめて流す前と、`@playwright/test` の版が上がったあとに、`npx playwright install chromium firefox` でテスト用のブラウザを入れる（Mac は macOS 14 以上）
- iPhone の Safari と同じ仕組みのブラウザ（WebKit）は、CI の別のジョブで流す。手元で流すときは `npx playwright install webkit` のあと
  `E2E_IPHONE=1 npm run test:e2e -- --project="iPhone youtube"`（YouTube 以外のテストも先に流れる）
- 写真を選ぶ画面や「戻る」の位置など、WebKit でも分からない iPhone の動きは、シミュレータのジョブ（`.github/workflows/iphone.yml`。台本は `scripts/iphone/`）で確かめる。
  `paths` のファイルを変えた PR でだけ流れ、マージの必須の確認には入っていない。流れたら、通るまでマージしない。iPhone のための直しを別のファイルに入れたら、`paths` に足す
- 実行の流れ：ローカル DB を起動 → `npx prisma db push` → `node scripts/dev-storage.js`（写真・動画の保存先と YouTube と曲の検索とスタジオの空きと通知の配信元の代役。`PUSH_DEV_ENDPOINT`・`MUSIC_DEV_ENDPOINT`・`STUDIO_DEV_ENDPOINT` は `.env.example` のとおりに設定する）と
  `node scripts/dev-ai.js`（AI の代役。`ANTHROPIC_API_KEY`・`ANTHROPIC_BASE_URL` は `.env.example` のとおりに設定する）→ `npm run test:e2e`
  （シード投入とアプリ起動は Playwright が行う）
- YouTube とつなぐと、動画の送り先がサイト全体で変わる。つないだ状態を試すテストは `e2e/youtube.spec.ts` だけに書く
  （ほかのテストが全部終わってから1つずつ流れる。`playwright.config.ts` の `youtube` と `iPhone youtube`）。
  このファイルだけを流すときは `--project=youtube --no-deps` を付ける
- YouTube の接続は1つしか持てないので、YouTube のテスト（E2E・結合）は手元の接続を消す。E2E は動画の記録も消す。代役とつないで確かめている途中に流したら、つなぎ直す
- 読み取り専用のテストは既存シードを使う。変更を伴うテストは専用データをそのテスト内で作る。
  題名は `uniqueTitle('<内容>')` で付ける（「E2E 」で始まる）。`e2e/global-teardown.ts` が、終了時に「E2E 」で始まるデータだけを消す
- 共有シードの利用者の役割やプロフィールを書き換えるテストは、専用の利用者（`roleTarget`・`profile`）を使う
  （共有の利用者を書き換えると、並列で走るほかのテストが壊れる）

## 結合テストのデータ

- 利用者は `src/test-support/integration.ts` の `createTestUser(役割)` で作る（メールアドレスは `@integration.test` で終わる）
- `afterAll` で `cleanUpTestData()` を呼ぶ。作った利用者と、その利用者にひもづくデータだけを消す
- 利用者にひもづかない行（回数制限の `RateLimit` など）を作るテストは、自分が作ったキーを控えておき、それだけを消す
  （開発中のデータを巻き込まない）
- 回数や使用量（`RateLimit`）を数えるテストで、「いま」を決まった日にするときは、2037年以降の日にする。期限の切れた行は、
  ほかの行を巻き込まないように本当の時刻で片付けるので、近い日にすると、その日を過ぎたときに落ちる
- メールの中身を確かめるときは、`resend` だけを代役にする（`jest.mock('resend')`）。それ以外（DB・自分のコード）は本物を使う
- AI（Claude の API）は、結合テストでは `runAssistant` の `ask` に決まった返事を渡し、E2E では代役（`scripts/dev-ai.js`）を使う。本物の API を呼ぶテストは書かない（料金がかかり、結果も毎回変わる）
- 外部サービス（メール送信・保存先・YouTube）へは実際に出ていかない設定で走る。出ていく処理を足したら、結合テストでは差し替える

## 骨抜き禁止

```ts
// ✕ 何も守っていない
expect(true).toBe(true)
expect(result).toBeDefined()

// ✕ 条件付きの素通り（データが無いと黙って成功扱いになる）
if (await likeButton.count() > 0) {
  await likeButton.click()
}

// ✕ 常時成功モック（本物が壊れても通る）
jest.mock('@/lib/permissions', () => ({ isAdmin: async () => true }))

// ✕ 環境がないと黙って成功扱い
if (!process.env.DATABASE_URL) return

// ☑ 前提データを自分で作り、期待値を固定して assert する。境界の両側を書く
expect(countAvailable(answers, 'ok')).toBe(3)
expect(countAvailable([], 'ok')).toBe(0)
```

- E2E でアプリ内部の API 応答をモックしない（結合を確かめるのが E2E の仕事）
- 押した結果が離れた所に出るとき（エラーの知らせ、AI の答えなど）は、`toBeVisible` に加えて `toBeInViewport` でも確かめる。Playwright は押す前に勝手に画面を動かすので、画面の外に出ていても通ってしまう
- `.only` / `.skip` を残したままコミットしない。不安定で外すときは理由と issue を書く
- 新規テストは先に Red（失敗）を確認してから実装する
- 「要素があれば操作する」と書かない。その要素が存在することを先に assert する

## テストの独立性（並列実行対応）

- 各テストが自分専用のデータを作り、終了時に片付ける。名前にはテスト固有の接頭辞を付ける
- 他のテストが作ったデータ・実行順序に依存しない
- `waitForTimeout` で待たず、`expect(...).toPass()` やロケータの自動待機を使う
- セレクタは role / label / testid を優先し、CSS クラスに依存しない（Tailwind のクラスは見た目の変更で変わる）
