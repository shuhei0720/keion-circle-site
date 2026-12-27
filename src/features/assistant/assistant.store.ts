// 会話の進行（画面側）。画面の部品の外に置くので、ほかの画面へ移っても頼みごとは続き、戻れば続きが見える。
import { EMPTY_CHAT, canResume, loadChat, removeSavedChats, saveChat, sendRequest, type Chat, type ChatItem, type PickedFile } from './assistant.client'
import type { AssistantRequest, Usage } from './assistant.types'

/** 「続きから」を自動で送る回数の上限。超えたら、利用者に続けるかどうかを任せる */
const AUTO_CONTINUE = 3
const STOPPED = '中止しました。始まっていた操作は実行されている場合があります。'

type ChatSnapshot = {
  chat: Chat
  /** 書いている途中の返事 */
  streaming: string
  /** いましていること。何もしていなければ null */
  status: string | null
  /** サイトの内容を書き換えた回数（画面を読み直すきっかけに使う） */
  acted: number
  /** 頼んだあとの使用量。まだ頼んでいなければ null */
  usage: Usage | null
}

/** サーバーで描くときと、会話を読み出す前に使う */
export const INITIAL_SNAPSHOT: ChatSnapshot = { chat: EMPTY_CHAT, streaming: '', status: null, acted: 0, usage: null }

const countFiles = (files: PickedFile[]) =>
  ([['photo', '写真', '枚'], ['video', '動画', '本']] as const)
    .map(([kind, label, unit]) => ({ label, unit, count: files.filter((file) => file.kind === kind).length }))
    .flatMap(({ label, unit, count }) => (count > 0 ? [`${label}${count}${unit}`] : []))
    .join('・')

type ChatStore = ReturnType<typeof createChatStore>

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

  /** 頼みごとを送る。選んであった写真と動画も一緒に渡す。受け付けられる前に失敗したら、書いた文章を返す（入力欄へ戻すため） */
  async function send(request: AssistantRequest): Promise<string | null> {
    if (running) return request.type === 'message' ? request.text : null
    const controller = new AbortController()
    running = controller
    // 「新しい会話」が押されたあとは、前の会話の続きが届いても捨てる
    const alive = () => running === controller
    const before = state.chat
    const items = before.items.filter((item) => item.kind !== 'error')
    const picked = request.type === 'message' ? before.tray : []
    if (request.type === 'message') {
      setChat({
        confirm: null,
        items: [...items, { kind: 'user', text: request.text, ...(picked.length > 0 ? { files: countFiles(picked) } : {}) }],
        files: [...before.files, ...picked.map(({ kind, url }) => ({ kind, url }))],
        tray: [],
        asking: { text: request.text, files: picked },
      })
    } else {
      setChat({ confirm: null, items })
    }
    // 答えの途中で読み込み直したときも残るように、先に印を付け、最後まで届いたら戻す
    setChat({ cut: true })
    set({ status: '送信中' })

    let reply = ''
    let failed: string | null = null
    let lost = false
    let cut = false
    let next: AssistantRequest | null = request.type === 'message' ? { ...request, added: picked.length } : request
    for (let round = 0; next && failed === null; round++) {
      const sending: AssistantRequest = next
      next = null
      try {
        await sendRequest(state.chat, sending, controller.signal, (event) => {
          if (!alive()) return
          switch (event.type) {
            case 'status':
              return set({ status: event.text })
            case 'text':
              reply += event.text
              return set({ streaming: reply })
            case 'history':
              setChat({ history: [...state.chat.history, event.message], asking: null })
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
            case 'usage':
              return set({ usage: event.usage })
            case 'paused':
              if (round < AUTO_CONTINUE) next = { type: 'continue' }
              return
            case 'error':
              failed = event.message
          }
        })
      } catch {
        failed = controller.signal.aborted ? STOPPED : '通信が切れました。'
        lost = !controller.signal.aborted
        cut = true
      }
      if (!alive()) return null
    }

    setChat({ asking: null, ...(cut ? {} : { cut: before.cut }) })
    let returned: string | null = null
    if (failed !== null) {
      const accepted = state.chat.history.length > before.history.length
      if (!accepted && request.type === 'message') {
        // 選んだものも戻す（待っている間に選び足したものは、そのうしろに続ける）
        setChat({ items, files: before.files, tray: [...picked, ...state.chat.tray] })
        returned = request.text
      }
      // 確認の返事が届いたか分からないときと、次の頼みが断られたときは、もう一度押せるように枠を戻す（二重に届いても、実行は1回だけ）
      if (!accepted) setChat({ confirm: before.confirm })
      const guide = returned !== null ? 'もう一度「頼む」を押してください。' : state.chat.confirm ? '下のボタンをもう一度押してください。' : canResume(state.chat) ? '「再試行」を押すと続きから始まります。' : ''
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
    /** 送り終えた写真・動画を、次の頼みに加える */
    pick: (file: PickedFile) => setChat({ tray: [...state.chat.tray, file] }),
    /** @returns 保存先から片付けてよい URL。途中で切れた頼みがあれば、これから使われるかもしれないので空 */
    unpick(url: string): string[] {
      setChat({ tray: state.chat.tray.filter((file) => file.url !== url) })
      return state.chat.cut ? [] : [url]
    },
    /** 受け付けられる前に読み込み直された頼みの文章を、1回だけ取り出す（入力欄へ戻すため） */
    takeUnsent(): string | null {
      if (running || !state.chat.asking) return null
      const { text } = state.chat.asking
      setChat({ asking: null })
      return text
    },
    /**
     * 会話を消して、始め直す。
     * @returns この会話で送った写真・動画の URL（使わなかったものの片付けに使う）。途中で切れた頼みがあれば、これから使われるかもしれないので空
     */
    reset(): string[] {
      const previous = running
      const sent = state.chat.cut ? [] : [...state.chat.files, ...state.chat.tray].map((file) => file.url)
      running = null
      previous?.abort()
      setChat(EMPTY_CHAT)
      set({ streaming: '', status: null })
      return sent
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
