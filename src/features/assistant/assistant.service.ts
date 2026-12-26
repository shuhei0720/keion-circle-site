// AI アシスタントの進行（AI を呼ぶ → 道具を使う、の繰り返し）。操作の権限は、道具が呼ぶ各機能の service が確かめる。
import type { BetaContentBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { ValidationError } from '@/lib/errors'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { MAX_HISTORY_CHARS, MAX_SEND_CHARS, buildContext, parseHistory, parseRequest, pendingToolUses, toHistoryContent } from './assistant.logic'
import { buildFilesNote, parseFiles } from './assistant.files'
import { askModel } from './assistant.model'
import { runTools } from './assistant.steps'
import type { AssistantEvent, HistoryMessage } from './assistant.types'
import { toolDefinitions } from './tools'
import type { ToolContext } from './tools/tool'

const DAY_MS = 24 * 60 * 60 * 1000
/** 1人が24時間に頼める回数と、サイト全体の回数（使った分だけ費用がかかるため） */
export const MAX_REQUESTS_PER_USER = 100
export const MAX_REQUESTS_PER_SITE = 300
/** 1回の要求の中で AI を呼ぶ回数の上限 */
const MAX_STEPS = 10
/** これを過ぎたら、次の AI の呼び出しは始めずに、いったん区切る（受け口の制限時間に掛からないようにする） */
const SOFT_LIMIT_MS = 60_000

type AssistantIo = {
  emit: (event: AssistantEvent) => void
  /** 待たずに進めてよい処理（お知らせメールなど）を預ける。受け口が、終わるまで見届ける */
  defer: ToolContext['defer']
  signal: AbortSignal
  /** AI の呼び出し。テストでは代役に差し替える */
  ask?: typeof askModel
}

async function assertWithinLimit(actor: Actor, now: Date): Promise<void> {
  const limits = [
    { key: rateLimitKey('assistant', actor.id), limit: MAX_REQUESTS_PER_USER },
    { key: rateLimitKey('assistant-site'), limit: MAX_REQUESTS_PER_SITE },
  ]
  if (!(await takeQuota(limits, DAY_MS, now))) throw new ValidationError('AI に頼める1日の回数の上限に達しました。時間をおいてやり直してください。')
}

/**
 * AI の返事のうち、やり取りに残す部分。
 * 使わなかった道具の呼び出しと、空白だけの文章は残さない（残すと、次の要求が断られる）。伝える中身が何も無ければ空にする。
 */
function keptContent(content: Parameters<typeof toHistoryContent>[0], usesTools: boolean): BetaContentBlockParam[] {
  const kept = toHistoryContent(content).filter((block) => (block.type === 'tool_use' ? usesTools : block.type !== 'text' || block.text.trim() !== ''))
  return kept.some((block) => block.type === 'text' || block.type === 'tool_use') ? kept : []
}

/**
 * 頼みごとを1回ぶん進める。途中のようすと結果は io.emit で1つずつ知らせる。
 * 会話はサーバーに残さない。画面が預かって、次に頼むときに送り返す。
 */
export async function runAssistant(actor: Actor, raw: { history: unknown; request: unknown; files?: unknown }, now: Date, io: AssistantIo): Promise<void> {
  const request = parseRequest(raw.request)
  const files = parseFiles(raw.files)
  // 確認の返事と続きは、始めた頼みごとを終わらせるためのもの。会話が長くなっていても受け付ける
  const history = [...parseHistory(raw.history, request.type === 'message' ? MAX_HISTORY_CHARS : MAX_SEND_CHARS)]
  const pending = pendingToolUses(history)
  if (request.type !== 'message' && pending.length === 0 && history.at(-1)?.role !== 'user') throw new ValidationError('続きがありません。新しく入力してください。')
  await assertWithinLimit(actor, now)

  const ctx: ToolContext = { actor, now, files, defer: io.defer }
  const ask = io.ask ?? askModel
  const tools = toolDefinitions(actor.role)
  const startedAt = Date.now()
  const add = (message: HistoryMessage) => {
    history.push(message)
    io.emit({ type: 'history', message })
  }

  if (request.type === 'message') {
    // 確認の枠に答えずに次のことを頼んだときは、待っていた操作をやめたものとして進める
    const skipped = pending.map((use) => ({
      type: 'tool_result' as const,
      tool_use_id: use.id,
      content: '利用者が確認の枠に答えずに、次のことを頼んだ。この操作は行っていないはずだが、必要なら調べて確かめること',
    }))
    const added = Math.min(request.added ?? 0, files.length)
    const said = [buildContext(actor, now), ...(added > 0 ? [buildFilesNote(files, added)] : []), ...(request.text ? [request.text] : [])]
    add({ role: 'user', content: [...skipped, ...said.map((text) => ({ type: 'text' as const, text }))] })
  } else if (pending.length > 0) {
    const results = await runTools(ctx, pending, request, io)
    if (!results) return
    add({ role: 'user', content: results })
  }

  for (let step = 0; step < MAX_STEPS; step++) {
    if (step > 0 && Date.now() - startedAt > SOFT_LIMIT_MS) break
    // 1回の要求の中で調べた結果が積み重なって、費用がふくらむのを止める
    if (JSON.stringify(history).length > MAX_SEND_CHARS) throw new ValidationError('調べる量が多すぎます。「新しい会話」から範囲をしぼって頼んでください。')
    io.emit({ type: 'status', text: '考え中' })
    const message = await ask({ messages: history, tools, signal: io.signal, onText: (text) => io.emit({ type: 'text', text }) })
    if (message.stop_reason === 'refusal') throw new ValidationError('この内容には答えられません。言い方を変えるか、「新しい会話」からやり直してください。')

    const usesTools = message.stop_reason === 'tool_use'
    const content = keptContent(message.content, usesTools)
    if (content.length > 0) add({ role: 'assistant', content })
    if (!usesTools) {
      if (message.stop_reason === 'max_tokens') throw new ValidationError('返事が長すぎるため中止しました。分けて頼んでください。')
      if (content.length === 0) throw new ValidationError('AI の返事が空でした。やり直してください。')
      return
    }

    const results = await runTools(ctx, pendingToolUses(history), null, io)
    if (!results) return
    add({ role: 'user', content: results })
  }
  io.emit({ type: 'paused' })
}
