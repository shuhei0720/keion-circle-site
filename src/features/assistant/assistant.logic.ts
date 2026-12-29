// AI アシスタントの純粋関数（受け取った内容の検証、AI に渡す前置き、返事の文章の分解）。
import type { BetaContentBlock, BetaContentBlockParam, BetaToolUseBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { ValidationError } from '@/lib/errors'
import { roleLabel } from '@/lib/roles'
import { cutText } from '@/lib/text'
import { formatInstant } from '@/lib/wallclock'
import { isBookingUrl } from '@/features/studios/studios.logic'
import type { AssistantRequest, HistoryMessage } from './assistant.types'
import { parseAnswers, parseTyped } from './questions.logic'

export const MAX_TEXT = 2000
/** 送り返されてくるやり取りの大きさの上限（文字数）。長い会話ほど、1回ごとの費用が増えるため */
export const MAX_HISTORY_CHARS = 120_000
/** 始めた頼みごとを終わらせるまでに、やり取りがふくらんでよい大きさ（文字数） */
export const MAX_SEND_CHARS = 300_000
const MAX_HISTORY_MESSAGES = 400

const BROKEN = '会話を読み取れませんでした。「新しい会話」からやり直してください。'

/** 画面が預かるやり取りに現れる部品の種類。これ以外は受け付けない（画像や、宣言していない道具を差し込ませない） */
const USER_BLOCKS = new Set(['text', 'tool_result'])
const ASSISTANT_BLOCKS = new Set(['text', 'thinking', 'redacted_thinking', 'tool_use', 'fallback'])

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function isBlock(value: unknown, allowed: Set<string>): boolean {
  if (!isRecord(value) || typeof value.type !== 'string' || !allowed.has(value.type)) return false
  if (value.type === 'text') return typeof value.text === 'string'
  if (value.type === 'tool_result') return typeof value.tool_use_id === 'string' && typeof value.content === 'string'
  if (value.type === 'tool_use') return typeof value.id === 'string' && typeof value.name === 'string' && isRecord(value.input)
  return true
}

/** 画面から送り返されてきたやり取りを確かめる */
export function parseHistory(raw: unknown, maxChars = MAX_HISTORY_CHARS): HistoryMessage[] {
  if (!Array.isArray(raw)) throw new ValidationError(BROKEN)
  if (raw.length > MAX_HISTORY_MESSAGES || JSON.stringify(raw).length > maxChars) {
    throw new ValidationError('会話が長すぎます。「新しい会話」からやり直してください。')
  }
  for (const [index, message] of raw.entries()) {
    if (!isRecord(message) || !Array.isArray(message.content) || message.content.length === 0) throw new ValidationError(BROKEN)
    // 先頭は必ず利用者。それ以外の役（system など）は受け付けない
    if (message.role !== 'user' && (message.role !== 'assistant' || index === 0)) throw new ValidationError(BROKEN)
    const allowed = message.role === 'user' ? USER_BLOCKS : ASSISTANT_BLOCKS
    if (!message.content.every((block) => isBlock(block, allowed))) throw new ValidationError(BROKEN)
  }
  return raw as HistoryMessage[]
}

export function parseRequest(raw: unknown): AssistantRequest {
  if (isRecord(raw)) {
    if (raw.type === 'message' || raw.type === 'answer') {
      const text = typeof raw.text === 'string' ? raw.text.trim() : ''
      const added = Number.isInteger(raw.added) && (raw.added as number) > 0 ? (raw.added as number) : 0
      if (text.length > MAX_TEXT) throw new ValidationError(`${MAX_TEXT}文字以内で入力してください`)
      const given = raw.type === 'answer' ? { answers: parseAnswers(raw.answers), typed: parseTyped(raw.typed) } : null
      // 任意の質問だけなら、答えが全部空のことがある
      if (given) return { type: 'answer', ...given, text, added }
      if (!text && added === 0) throw new ValidationError('頼みたいことを入力してください')
      return { type: 'message', text, added }
    }
    if (raw.type === 'decision' && typeof raw.approved === 'boolean' && typeof raw.digest === 'string') {
      return { type: 'decision', approved: raw.approved, digest: raw.digest }
    }
    if (raw.type === 'continue') return { type: 'continue' }
  }
  throw new ValidationError(BROKEN)
}

/** まだ結果を返していない道具の呼び出し（最後が AI の番のときだけ。ふだんは空） */
export function pendingToolUses(history: HistoryMessage[]): BetaToolUseBlockParam[] {
  const last = history.at(-1)
  if (last?.role !== 'assistant' || typeof last.content === 'string') return []
  return last.content.filter((block): block is BetaToolUseBlockParam => block.type === 'tool_use')
}

/**
 * AI の返事を、やり取りに残す形にする。
 * 途中で別のモデルに代わった返事では、代わる前の「考えた内容」と「道具の呼び出し」を除く（API の決まり。残すと次の要求が断られる）。
 */
export function toHistoryContent(content: BetaContentBlock[]): BetaContentBlockParam[] {
  const boundary = content.findLastIndex((block) => block.type === 'fallback')
  return content.filter((block, index) => index >= boundary || !['thinking', 'redacted_thinking', 'tool_use'].includes(block.type)) as BetaContentBlockParam[]
}

/**
 * 頼みごとの前に付ける、いまの時刻と頼んだ人の情報。
 * 毎回変わるので、AI への指示文（変えないほうが安くて速い）ではなく、頼みごとの側に入れる。
 */
export function buildContext(actor: { name: string | null; role: string }, now: Date): string {
  const name = cutText((actor.name ?? '').replace(/[\s<>]+/g, ' ').trim(), 40) || '名前未設定'
  return `<context>\n現在の日時: ${formatInstant(now, 'full')}（日本時間）\n頼んでいる人: ${name}\n役割: ${roleLabel(actor.role)}\n</context>`
}

// ---------- 頼み方の例 ----------

/**
 * 頼み方の例。押すと、そのまま送る。日付・場所・曲名のような毎回変わるものは文に入れず、AI があとで聞く。
 * 新しく作るときと、まとめて直すときの入り口だけにする（回答や出欠は、画面で1回押せば済む）。admin は、管理者だけができる頼み
 */
const EXAMPLES: (string | { admin: string })[] = [
  '日程調整を作って',
  { admin: '日程調整から予定を作って' },
  { admin: 'ライブの予定を作って' },
  { admin: '曲の投票を作って' },
  { admin: '投票で曲を決めて' },
  { admin: '活動報告を作って' },
  { admin: '活動報告に写真を足して' },
  { admin: '集金の表を作って' },
]

/** その人の権限でできる頼み方の例 */
export function exampleRequests(isAdmin: boolean): string[] {
  return EXAMPLES.flatMap((request) => (typeof request === 'string' ? [request] : isAdmin ? [request.admin] : []))
}

// ---------- 返事の文章 ----------

type ReplySegment = { type: 'text'; value: string } | { type: 'link'; label: string; href: string }

/** リンクしてよい、サイトの中の画面 */
const INTERNAL_PATH = /^\/(?:$|(?:posts|schedule|polls|users|profile|events|activity-schedules|songs|fees|assistant|guide|start|backup)(?:[/?][\w\-./?=&]*)?$|auth\/forgot-password$)/

/** サイトの中の画面を指すリンクだけを通す。外のサイトや、操作の受け口（/api）には飛ばさない（% も通さない。%2e%2e は .. と同じ意味になる） */
export function isInternalPath(href: string): boolean {
  return INTERNAL_PATH.test(href) && !href.includes('//') && !href.includes('..')
}

/**
 * 返事の1行を、文字とリンク（`[題名](/polls/…)`）に分ける。
 * 返事には、ほかの人が書いた文章が混ざることがあるので、外部へのリンクは有効にしない（ただの文字として出す）。スタジオの予約ページだけは通す。
 */
export function parseReplyLine(line: string): ReplySegment[] {
  const segments: ReplySegment[] = []
  const push = (value: string) => {
    if (value) segments.push({ type: 'text', value })
  }
  // 太字や見出しの記号は、書かないように指示してあるが、書かれても画面には出さない
  const text = line.replace(/^#{1,4}\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[-*]\s+/, '・')
  let last = 0
  for (const match of text.matchAll(/\[([^\]\n]{1,200})\]\(([^)\s]{1,300})\)/g)) {
    push(text.slice(last, match.index))
    const [whole, label, href] = match
    if (isInternalPath(href) || isBookingUrl(href)) segments.push({ type: 'link', label, href })
    else push(`${label}（${href}）`)
    last = match.index + whole.length
  }
  push(text.slice(last))
  return segments
}
