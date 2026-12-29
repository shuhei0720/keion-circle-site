// 落ちたテストに、返事の来ていない通信と、そのときのサーバー・データベースの様子を付ける。
// 「保存中…」のまま止まったときに、ブラウザ・サーバー・データベースのどこで止まったかを見分けるため
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { BrowserContext, Request, TestInfo } from '@playwright/test'
import { withDatabase } from './database'

/** 調べるのを待つ上限。調べている途中で止まって、もとの失敗を隠さないように */
const CHECK_MS = 5000

const now = () => new Date().toISOString().slice(11, 23)
/** 「fetch failed」だけでは、断られたのか途中で切れたのかが分からないので、もとの理由も書く */
function reasonOf(err: unknown): string {
  const cause = err instanceof Error && err.cause ? ` / ${err.cause}` : ''
  return `調べられませんでした（${`${err}${cause}`.replace(/\s+/g, ' ').slice(0, 200)}）`
}

/** 終わっていない通信と、その説明 */
type OpenRequests = Map<Request, string>

/** 「?」より後ろは書かない。パスワードの再設定のリンクなどに、鍵が入っている。回答リンクの鍵は途中に入るので残る（テスト用の DB のもの） */
function describe(request: Request): string {
  const [path, query] = request.url().split('?')
  return `${now()} ${request.method()} ${path}${query ? '?…' : ''}`
}

/** 画面の通信を見ておく */
export function watchRequests(context: BrowserContext): OpenRequests {
  const open: OpenRequests = new Map()
  context.on('request', (request) => open.set(request, describe(request)))
  context.on('response', (response) => {
    const line = open.get(response.request())
    if (line) open.set(response.request(), `${line}（${response.status()}。途中まで届いた）`)
  })
  context.on('requestfinished', (request) => open.delete(request))
  context.on('requestfailed', (request) => open.delete(request))
  return open
}

/** WebKit の部品が動いている時間。通信の係（NetworkProcess）だけが新しければ、途中で落ちて作り直されている */
async function findWebKitProcesses(): Promise<string> {
  const { stdout } = await promisify(execFile)('ps', ['-eo', 'etime,comm'], { timeout: CHECK_MS })
  const lines = stdout.split('\n').filter((line) => /WebKit|WPE/.test(line))
  return lines.join('\n') || 'なし'
}

async function checkServer(url: string): Promise<string> {
  const startedAt = Date.now()
  const { status } = await fetch(url, { signal: AbortSignal.timeout(CHECK_MS) })
  return `${status}（${Date.now() - startedAt}ミリ秒）`
}

/** 接続ごとの、最後の問い合わせ */
async function findLastQueries(): Promise<string> {
  const rows = await withDatabase(
    (prisma) => prisma.$queryRaw<{ line: string }[]>`
      SELECT concat_ws(' ', to_char(query_start AT TIME ZONE 'UTC', 'HH24:MI:SS.MS'), state, wait_event_type, left(query, 160)) AS line
      FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() ORDER BY query_start DESC NULLS LAST`
  )
  return rows.map(({ line }) => line).join('\n') || 'なし'
}

const checkDatabase = () =>
  Promise.race([findLastQueries(), new Promise<never>((_, reject) => setTimeout(reject, CHECK_MS, `${CHECK_MS}ミリ秒で返事なし`))])

/** 返事の来ていない通信と、サーバー・データベースの様子を、テストの報告に付ける */
export async function attachUnanswered(open: OpenRequests, testInfo: TestInfo): Promise<void> {
  const checkedAt = now()
  const requests = [...open.values()].join('\n') || 'なし'
  const processes = await findWebKitProcesses().catch(reasonOf)
  // サーバーに聞く前に見る。聞いたあとだと、その問い合わせが混ざる
  const queries = await checkDatabase().catch(reasonOf)
  const server = await checkServer(`${testInfo.project.use.baseURL}/auth/signin`).catch(reasonOf)
  const body = `調べた時刻: ${checkedAt}（UTC）\n\nWebKit の部品:\n${processes}\n\n返事の来ていない通信:\n${requests}\n\nサーバー: ${server}\n\nデータベース:\n${queries}`
  await testInfo.attach('返事の来ていない通信', { body, contentType: 'text/plain' })
}
