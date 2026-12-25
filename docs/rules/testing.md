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
| 結合 | Jest | 対象ファイルの隣の `__tests__/<名前>.integration.test.ts` | `npm run test:integration` | service と DB をまたぐ制御フロー |
| E2E | Playwright | `e2e/<機能>.spec.ts` | `npm run test:e2e` | 主要フロー・認可・状態遷移 |

- `npm test` は watch モードで終了しない。エージェントと CI は使わない
- E2E を1ファイルだけ流すときは `npx playwright test e2e/<機能>.spec.ts --project=chromium`
- 新しく作った `src/features/**`・`src/lib/**` のファイルは、`jest.config.js` の `collectCoverageFrom` に含める（現状は列挙式のため、足さないとカバレッジの対象外になる）

## 接続先の確認（テストを流す前に必ず）

`e2e/global-setup.ts` は固定パスワードの管理者ユーザーを作成・更新する。本番 DB に向けて流すと、既知のパスワードのサイト管理者ができてしまう。

- テストは `localhost` の PostgreSQL にだけ接続する。`DATABASE_URL` のホストが `localhost` / `127.0.0.1` 以外なら実行しない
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

E2E は、固定のシードデータを入れたデータベースに対して走らせる。シードの定義は `e2e/global-setup.ts` の1か所に集約し、テスト内で独自のマジック値を作らない。

| メール | ロール | 用途 | ログイン関数（`e2e/helpers.ts`） |
| --- | --- | --- | --- |
| `admin@example.com` | site_admin | サイト管理者の操作 | `loginAsSiteAdmin` |
| `admin-role@example.com` | admin | 管理者の操作（ユーザー管理は不可） | `loginAsAdminRole` |
| `test@example.com` | member | 一般メンバーの操作 | `loginAsMember` |
| `unverified@example.com` | member（メール未検証） | 未検証ユーザーのログイン拒否 | — |

- ログインは `e2e/helpers.ts` の関数を使う。テスト内にメールアドレスやパスワードを直書きしない
- 実行の流れ：ローカル DB を起動 → `npx prisma db push` → `npm run test:e2e`（シード投入とアプリ起動は Playwright が行う）
- 読み取り専用のテストは既存シードを使う。変更を伴うテストは専用データをそのテスト内で作り、後始末する（共有シードを書き換えると並列実行で他のテストが壊れる）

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
- `.only` / `.skip` を残したままコミットしない。不安定で外すときは理由と issue を書く
- 新規テストは先に Red（失敗）を確認してから実装する
- 「要素があれば操作する」と書かない。その要素が存在することを先に assert する

## テストの独立性（並列実行対応）

- 各テストが自分専用のデータを作り、終了時に片付ける。名前にはテスト固有の接頭辞を付ける
- 他のテストが作ったデータ・実行順序に依存しない
- `waitForTimeout` で待たず、`expect(...).toPass()` やロケータの自動待機を使う
- セレクタは role / label / testid を優先し、CSS クラスに依存しない（Tailwind のクラスは見た目の変更で変わる）

## 既知の乖離（解消したらこの節から消す）

- 既存の E2E（`e2e/*.spec.ts`）には、条件付きの素通り・`waitForTimeout`・CSS クラスのセレクタが多く残っている。リファクタリングの安全網としては弱い。画面を作り直す前に、その画面の E2E を上のルールに沿って書き直す
- `src/app/api/__tests__/posts.test.ts` は `expect(true).toBe(true)` だけの空テスト
- 結合テストの基盤が無い。`jest.setup.js` が Prisma を全体でモックしているため、実 DB に対する Jest テストを書けない。整備するまでは、DB をまたぐ検証は E2E で行う
- `e2e/global-setup.ts` に接続先のガード（`localhost` 以外なら例外で止める）が無い
