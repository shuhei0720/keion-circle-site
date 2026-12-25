// 会話の進行（画面側）。画面の部品の外に置くので、ほかの画面へ移っても頼みごとは続き、戻れば続きが見える。
import { EMPTY_CHAT, canResume, loadChat, removeSavedChats, saveChat, sendRequest, type Chat, type ChatItem } from './assistant.client'
import type { AssistantRequest } from './assistant.types'

/** 「続きから」を自動で送る回数の上限。超えたら、利用者に続けるかどうかを任せる */
const AUTO_CONTINUE = 3
const STOPPED = '止めました。すでに始まっていた操作は、行われていることがあります。'

export type ChatSnapshot = {
  chat: Chat
  /** 書いている途中の返事 */
  streaming: string
  /** いましていること。何もしていなければ null */
  status: string | null
  /** サイトの内容を書き換えた回数（画面を読み直すきっかけに使う） */
  acted: number
}

/** サーバーで描くときと、会話を読み出す前に使う */
export const INITIAL_SNAPSHOT: ChatSnapshot = { chat: EMPTY_CHAT, streaming: '', status: null, acted: 0 }

export type ChatStore = ReturnType<typeof createChatStore>

export function createChatStore(userId: string) {
  let state: ChatSnapshot = { ...INITIAL_SNAPSHOT, chat: loadChat(userId) }
  let running: AbortController | null = null
  const listeners = new Set<() => void>()

  function set(next: Partial<ChatSnapshot>) {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  function setChat(next: Partial<Chat>) {
    const chat = { ...state.chat, ...next }
    saveChat(userId, chat)
    set({ chat })
  }
  const addItem = (item: ChatItem) => setChat({ items: [...state.chat.items, item] })

  /** 頼みごとを送る。受け付けられる前に失敗したら、書いた文章を返す（入力欄へ戻すため） */
  async function send(request: AssistantRequest): Promise<string | null> {
    if (running) return request.type === 'message' ? request.text : null
    const controller = new AbortController()
    running = controller
    // 「新しい会話」が押されたあとは、前の会話の続きが届いても捨てる
    const alive = () => running === controller
    const before = state.chat
    const items = before.items.filter((item) => item.kind !== 'error')
    setChat({ confirm: null, items: request.type === 'message' ? [...items, { kind: 'user', text: request.text }] : items })
    set({ status: '送っています' })

    let reply = ''
    let failed: string | null = null
    let lost = false
    let next: AssistantRequest | null = request
    for (let round = 0; next && failed === null; round++) {
      const sending: AssistantRequest = next
      next = null
      try {
        await sendRequest(state.chat.history, sending, controller.signal, (event) => {
          if (!alive()) return
          switch (event.type) {
            case 'status':
              return set({ status: event.text })
            case 'text':
              reply += event.text
              return set({ streaming: reply })
            case 'history':
              setChat({ history: [...state.chat.history, event.message] })
              // 返事が1つ書き終わったら、確定した発言として並べる
              if (event.message.role === 'assistant') {
                if (reply.trim()) addItem({ kind: 'reply', text: reply })
                reply = ''
                set({ streaming: '' })
              }
              return
            case 'done':
              addItem({ kind: 'done', label: event.label, href: event.href })
              return set({ acted: state.acted + 1 })
            case 'confirm':
              return setChat({ confirm: { items: event.items, also: event.also, digest: event.digest, changed: event.changed } })
            case 'paused':
              if (round < AUTO_CONTINUE) next = { type: 'continue' }
              return
            case 'error':
              failed = event.message
          }
        })
      } catch {
        failed = controller.signal.aborted ? STOPPED : '通信が途中で切れました。'
        lost = !controller.signal.aborted
      }
      if (!alive()) return null
    }

    let returned: string | null = null
    if (failed !== null) {
      const accepted = state.chat.history.length > before.history.length
      if (!accepted && request.type === 'message') {
        setChat({ items })
        returned = request.text
      }
      // 確認の返事が届いたか分からないときは、もう一度押せるように枠を戻す（二重に届いても、実行は1回だけ）
      if (!accepted && request.type === 'decision') setChat({ confirm: before.confirm })
      const guide = returned !== null ? 'もう一度「頼む」を押してください。' : state.chat.confirm ? '上の枠のボタンを、もう一度押してください。' : canResume(state.chat) ? '「もう一度試す」を押すと、続きから進めます。' : ''
      addItem({ kind: 'error', text: lost ? `${failed}${guide}` : failed })
    }
    running = null
    set({ streaming: '', status: null })
    return returned
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    snapshot: () => state,
    send,
    stop: () => running?.abort(),
    /** 会話を消して、始め直す */
    reset() {
      const previous = running
      running = null
      previous?.abort()
      setChat(EMPTY_CHAT)
      set({ streaming: '', status: null })
    },
  }
}

let current: { userId: string; store: ChatStore } | null = null

/** このタブの会話。別の人がログインしたら、前の人の会話は捨てる */
export function getChatStore(userId: string): ChatStore {
  if (current?.userId !== userId) {
    current?.store.reset()
    current = { userId, store: createChatStore(userId) }
  }
  return current.store
}

/** ログアウトするときに、このタブに残っている会話を消す（共用のパソコンで、次の人に見えないように） */
export function clearChats(): void {
  current?.store.reset()
  current = null
  removeSavedChats()
}
