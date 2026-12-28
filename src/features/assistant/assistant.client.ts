// 画面側の通信と、会話の一時保存（ブラウザのタブの中だけ。サーバーには残さない）。
import type { AssistantEvent, AssistantRequest, ChatFile, Confirmation, HistoryMessage } from './assistant.types'
import type { Question } from './questions.logic'

export type ChatItem =
  /** files は、一緒に選んだもの（例: 写真12枚・動画1本） */
  | { kind: 'user'; text: string; files?: string }
  | { kind: 'reply'; text: string }
  | { kind: 'done'; label: string; href: string | null }
  | { kind: 'error'; text: string }

export type PendingConfirm = { items: Confirmation[]; also: string[]; digest: string; changed: boolean }

/** 答えを待っている質問。given は選択肢から選んだもの、picked は日付の欄に入れた値、typed は書いたもの（どれも質問の順）。ほかの画面へ移っても、読み込み直しても残る */
export type PendingQuestion = { questions: Question[]; given?: string[][]; picked?: string[]; typed?: string[] }

/** 選んで送り終えたもの。name は画面に出すだけで、サーバーには渡さない */
export type PickedFile = ChatFile & { name: string }

export type Chat = {
  history: HistoryMessage[]
  items: ChatItem[]
  confirm: PendingConfirm | null
  question: PendingQuestion | null
  /** この会話で AI に渡した写真と動画（選んだ順。「写真1」のような名前は、この順番で決まる） */
  files: ChatFile[]
  /** 選んだが、まだ頼んでいないもの */
  tray: PickedFile[]
  /** 途中で切れた頼みがあるか。サーバーではまだ動いていて、選んだものがこれから使われるかもしれない */
  cut: boolean
  /** 送ったが、まだ受け付けられていない頼み。読み込み直したときに、文章と選んだものを戻すのに使う */
  asking: { text: string; files: PickedFile[]; question: PendingQuestion | null; items: ChatItem[] } | null
}

export const EMPTY_CHAT: Chat = { history: [], items: [], confirm: null, question: null, files: [], tray: [], cut: false, asking: null }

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
    const chat = { ...EMPTY_CHAT, ...saved }
    if (!chat.asking) return chat
    // 頼んだ直後に読み込み直された。選んだものを、頼む前の状態に戻す（文章は、画面が asking から入力欄へ戻す）
    return {
      ...chat,
      items: [...chat.asking.items, { kind: 'error', text: `送信の途中でページが読み込み直されました。もう一度「${chat.asking.question ? '答える' : '頼む'}」を押してください。` }],
      question: chat.asking.question,
      files: chat.files.slice(0, chat.files.length - chat.asking.files.length),
      tray: [...chat.asking.files, ...chat.tray],
    }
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

/** 最後の要求が、答えの途中で止まっているか（「再試行」で続きから進められる） */
export function canResume(chat: Chat): boolean {
  const last = chat.history.at(-1)
  if (!last || chat.confirm || chat.question) return false
  return last.role === 'user' || (Array.isArray(last.content) && last.content.some((block) => block.type === 'tool_use'))
}

/** 頼みごとを送り、届いた知らせを1つずつ onEvent に渡す。通信が途中で切れたら例外を投げる */
export async function sendRequest({ history, files }: Pick<Chat, 'history' | 'files'>, request: AssistantRequest, signal: AbortSignal, onEvent: (event: AssistantEvent) => void): Promise<void> {
  const response = await fetch('/api/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ history, files, request }), signal })
  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    onEvent({ type: 'error', message: response.status === 401 ? 'ログインが切れました。ページを読み込み直して、もう一度ログインしてください。' : (body?.error ?? '送信できませんでした。やり直してください。') })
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
