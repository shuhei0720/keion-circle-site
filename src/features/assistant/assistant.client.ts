// 画面側の通信と、会話の一時保存（ブラウザのタブの中だけ。サーバーには残さない）。
import type { AssistantEvent, AssistantRequest, Confirmation, HistoryMessage } from './assistant.types'

export type ChatItem =
  | { kind: 'user'; text: string }
  | { kind: 'reply'; text: string }
  | { kind: 'done'; label: string; href: string | null }
  | { kind: 'error'; text: string }

export type PendingConfirm = { items: Confirmation[]; also: string[]; digest: string; changed: boolean }

export type Chat = {
  history: HistoryMessage[]
  items: ChatItem[]
  confirm: PendingConfirm | null
}

export const EMPTY_CHAT: Chat = { history: [], items: [], confirm: null }

const STORE_PREFIX = 'bold-assistant:'
const ASK_KEY = 'bold-assistant-ask'
const ASK_LIFETIME_MS = 60_000
let askInMemory: string | null = null

/** 同じタブで別の人がログインしたときに、前の人の会話を出さない（見つけたら消す） */
export function loadChat(userId: string): Chat {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(STORE_PREFIX) && key !== STORE_PREFIX + userId) sessionStorage.removeItem(key)
    }
    const saved = JSON.parse(sessionStorage.getItem(STORE_PREFIX + userId) ?? 'null') as Partial<Chat> | null
    if (!saved || !Array.isArray(saved.history) || !Array.isArray(saved.items)) return EMPTY_CHAT
    return { history: saved.history, items: saved.items, confirm: saved.confirm ?? null }
  } catch {
    return EMPTY_CHAT
  }
}

export function saveChat(userId: string, chat: Chat): void {
  try {
    sessionStorage.setItem(STORE_PREFIX + userId, JSON.stringify(chat))
  } catch {
    // 保存できない設定のブラウザでは、画面を開いている間だけ覚えておく
  }
}

/** このタブに保存した会話と、受け渡し中の頼みごとを、すべて消す */
export function removeSavedChats(): void {
  askInMemory = null
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(STORE_PREFIX) || key === ASK_KEY) sessionStorage.removeItem(key)
  } catch {
    // 保存できない設定のブラウザでは、残っているものも無い
  }
}

/** ほかの画面（ホーム）の入力欄から頼まれたことを、AI の画面へ受け渡す */
export function handOverAsk(userId: string, text: string, now = Date.now()): void {
  askInMemory = JSON.stringify({ userId, text, at: now })
  try {
    sessionStorage.setItem(ASK_KEY, askInMemory)
  } catch {
    // 保存できない設定のブラウザでは、この画面の中だけで受け渡す
  }
}

/**
 * 受け渡された頼みごとを、1回だけ取り出す。
 * 別の人が頼んだものと、時間のたったものは、送らずに捨てる（ログインし直した人の権限で、前の人の頼みが実行されるのを防ぐ）。
 */
export function takeAsk(userId: string, now = Date.now()): string | null {
  let raw = askInMemory
  askInMemory = null
  try {
    raw = sessionStorage.getItem(ASK_KEY) ?? raw
    sessionStorage.removeItem(ASK_KEY)
  } catch {
    // 保存できない設定のブラウザ
  }
  const saved = JSON.parse(raw ?? 'null') as { userId: string; text: string; at: number } | null
  return saved && saved.userId === userId && now - saved.at < ASK_LIFETIME_MS ? saved.text : null
}

/** 最後の要求が、答えの途中で止まっているか（「もう一度試す」で続きから進められる） */
export function canResume(chat: Chat): boolean {
  const last = chat.history.at(-1)
  if (!last || chat.confirm) return false
  return last.role === 'user' || (Array.isArray(last.content) && last.content.some((block) => block.type === 'tool_use'))
}

/** 頼みごとを送り、届いた知らせを1つずつ onEvent に渡す。通信が途中で切れたら例外を投げる */
export async function sendRequest(history: HistoryMessage[], request: AssistantRequest, signal: AbortSignal, onEvent: (event: AssistantEvent) => void): Promise<void> {
  const response = await fetch('/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ history, request }), signal })
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    onEvent({ type: 'error', message: response.status === 401 ? 'ログインが切れました。ページを読み込み直して、もう一度ログインしてください。' : (body?.error ?? 'うまく送れませんでした。もう一度お試しください。') })
    return
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let finished = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line) continue
      const event = JSON.parse(line) as AssistantEvent
      if (event.type === 'end' || event.type === 'error') finished = true
      onEvent(event)
    }
  }
  if (!finished) throw new Error('応答が途中で切れました')
}
