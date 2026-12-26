'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { canResume, takeAsk, type ChatItem } from '../assistant.client'
import { INITIAL_SNAPSHOT, getChatStore } from '../assistant.store'
import type { AssistantRequest } from '../assistant.types'
import { SoundBars } from '@/components/SoundBars'
import { AskForm } from './AskForm'
import { ConfirmBox } from './ConfirmBox'
import { discardFiles } from './discard-files'
import type { Attachable } from './FilePicker'
import { Reply } from './Reply'
import { useFollowChat } from './useFollowChat'

type Props = { userId: string; examples: string[]; attachable: Attachable }

function Item({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="chat-user">
          <span className="sr-only">あなた: </span>
          {item.text}
          {item.files && <div className="meta">{item.files}</div>}
        </div>
      )
    case 'reply':
      return (
        <div className="chat-reply">
          <Reply text={item.text} />
        </div>
      )
    case 'done':
      return (
        <p className="chat-done">
          <strong>済</strong> {item.href ? <Link href={item.href}>{item.label}</Link> : item.label}
        </p>
      )
    case 'error':
      return (
        <p className="note-error" role="alert">
          {item.text}
        </p>
      )
  }
}

/** AI に頼みごとをする画面。会話はこのタブの中だけに置く */
export function AssistantChat({ userId, examples, attachable }: Props) {
  const router = useRouter()
  const [text, setText] = useState('')
  // 「新しい会話」で入力欄を作り直し、前の会話で送っている途中のものと、頼むのを待っているものをやめる
  const [conversation, setConversation] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  // 会話はブラウザにしか無いので、サーバーで描くときは空にしておく
  const subscribe = useCallback((listener: () => void) => getChatStore(userId).subscribe(listener), [userId])
  const snapshot = useSyncExternalStore(subscribe, () => getChatStore(userId).snapshot(), () => INITIAL_SNAPSHOT)
  const { chat, streaming, status, acted } = snapshot
  const ready = snapshot !== INITIAL_SNAPSHOT
  const busy = status !== null

  /** 受け付けられなかった文章を、入力欄へ戻す。待っている間に次の文章を書きはじめていたら、上書きしない */
  const giveBack = useCallback((returned: string | null) => {
    if (returned) setText((written) => written || returned)
  }, [])
  const send = (request: AssistantRequest) => getChatStore(userId).send(request).then(giveBack)

  // ホームの入力欄から来たときは、そのまま送る。頼んだ直後に読み込み直されていたら、文章を入力欄へ戻す
  useEffect(() => {
    const ask = takeAsk(userId)
    const store = getChatStore(userId)
    const returned = ask ? store.send({ type: 'message', text: ask }) : Promise.resolve(store.takeUnsent())
    void returned.then(giveBack)
  }, [giveBack, userId])

  // サイドバーなど、いま出ている画面にも、行った結果を反映する
  const refreshed = useRef(0)
  useEffect(() => {
    if (busy || refreshed.current === acted) return
    refreshed.current = acted
    router.refresh()
  }, [acted, busy, router])

  const { log, box, tail } = useFollowChat({ items: chat.items, confirm: chat.confirm, streaming, busy })

  function reset() {
    discardFiles(attachable, getChatStore(userId).reset())
    setConversation((count) => count + 1)
  }
  useEffect(() => {
    if (conversation > 0) input.current?.focus()
  }, [conversation])

  return (
    <div className="chat">
      {chat.items.length === 0 && (
        <>
          <p>{attachable.photos === 'post' ? '予定の登録・日程調整・活動報告などができます。報告の写真と動画も、ここで選べます。' : '予定の確認・出欠の回答・日程調整などができます。'}削除はできません。</p>
          <h2 className="section-title">例</h2>
          <ul className="chat-examples">
            {examples.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  className="btn"
                  disabled={!ready}
                  onClick={() => {
                    setText(example)
                    input.current?.focus()
                  }}
                >
                  {example}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div ref={log} role="log" aria-label="やり取り" className="chat-log" data-live={busy || undefined}>
        {chat.items.map((item, index) => (
          <Item key={index} item={item} />
        ))}
        {streaming && (
          <div className="chat-reply" aria-hidden="true">
            <Reply text={streaming} />
          </div>
        )}
      </div>
      {chat.confirm && <ConfirmBox ref={box} confirm={chat.confirm} busy={busy} onDecide={(approved) => chat.confirm && void send({ type: 'decision', approved, digest: chat.confirm.digest })} />}
      <div ref={tail}>
        <div role="status" className="chat-status">
          {busy && (
            <>
              <SoundBars /> {status}…{' '}
              <button type="button" className="linklike" onClick={() => getChatStore(userId).stop()}>
                中止
              </button>
            </>
          )}
        </div>
        {!busy && canResume(chat) && (
          <p>
            <button type="button" className="btn" onClick={() => void send({ type: 'continue' })}>
              {chat.items.at(-1)?.kind === 'error' ? '再試行' : '続ける'}
            </button>
          </p>
        )}
      </div>

      <AskForm
        key={conversation}
        text={text}
        onText={setText}
        input={input}
        ready={ready}
        busy={busy}
        attachable={attachable}
        tray={chat.tray}
        sent={chat.files}
        onPick={(file) => getChatStore(userId).pick(file)}
        onUnpick={(url) => discardFiles(attachable, getChatStore(userId).unpick(url))}
        onAsk={(value) => {
          // 送信を待つ間に、選んだものも文章も無くなっていることがある
          if (value || getChatStore(userId).snapshot().chat.tray.length > 0) void send({ type: 'message', text: value })
        }}
      >
        {chat.items.length > 0 && (
          <button type="button" className="btn" onClick={reset}>
            新しい会話
          </button>
        )}
      </AskForm>
    </div>
  )
}
