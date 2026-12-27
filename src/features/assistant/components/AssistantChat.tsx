'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { canResume, takeAsk, type ChatItem } from '../assistant.client'
import { INITIAL_SNAPSHOT, getChatStore } from '../assistant.store'
import type { AssistantRequest, Usage } from '../assistant.types'
import { SoundBars } from '@/components/SoundBars'
import { AskForm } from './AskForm'
import { ConfirmBox } from './ConfirmBox'
import { ExampleList, type ExampleTopic } from './ExampleList'
import { discardFiles } from './discard-files'
import type { Attachable } from './FilePicker'
import { Reply } from './Reply'
import { UsageMeter } from './UsageMeter'
import { focusBlank } from './focus-blank'
import { useFollowChat } from './useFollowChat'

type Props = {
  userId: string
  examples: ExampleTopic[]
  attachable: Attachable
  /** 画面を開いたときの使用量 */
  usage: Usage
  /** 送る前に読んでもらう注意。例文が長いので、その下ではなく入力欄のすぐ下に出す */
  children: ReactNode
}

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
export function AssistantChat({ userId, examples, attachable, usage, children }: Props) {
  const router = useRouter()
  const [text, setText] = useState('')
  // 「新しい会話」で入力欄を作り直し、前の会話で送っている途中のものと、頼むのを待っているものをやめる
  const [conversation, setConversation] = useState(0)
  const [waiting, setWaiting] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  // 会話はブラウザにしか無いので、サーバーで描くときは空にしておく
  const subscribe = useCallback((listener: () => void) => getChatStore(userId).subscribe(listener), [userId])
  const snapshot = useSyncExternalStore(subscribe, () => getChatStore(userId).snapshot(), () => INITIAL_SNAPSHOT)
  const { chat, streaming, status, acted } = snapshot
  // 画面を開いたときの量と、頼んだあとに届いた量の、新しいほうを出す
  const shown = snapshot.usage && snapshot.usage.at > usage.at ? snapshot.usage : usage
  const ready = snapshot !== INITIAL_SNAPSHOT
  const busy = status !== null

  /** 送らなかった文章を、入力欄へ戻す。次の文章が入っていたら、その前に足す */
  const giveBack = useCallback((returned: string | null) => {
    if (returned) setText((written) => [returned, written].filter(Boolean).join('\n'))
  }, [])
  const send = (request: AssistantRequest) => getChatStore(userId).send(request).then(giveBack)

  /** ホームから来た頼みを、前の頼みが途中だったので送らずに、入力欄へ入れたか */
  const [held, setHeld] = useState(false)

  // ホームから来たときは、そのまま送る。頼んだ直後に読み込み直されていたら、文章を入力欄へ戻す
  useEffect(() => {
    const ask = takeAsk(userId)
    const store = getChatStore(userId)
    const unsent = store.takeUnsent()
    // 返事の最中は送れない。確認の枠や「再試行」が出ているときに送ると、途中の操作が取り消される
    const { chat, status } = store.snapshot()
    const unfinished = status !== null || chat.confirm !== null || canResume(chat)
    const sent = ask && !unfinished && !unsent ? store.send({ type: 'message', text: ask }) : Promise.resolve(ask)
    void sent.then((returned) => {
      giveBack(returned)
      giveBack(unsent)
      if (ask && unfinished) setHeld(true)
    })
  }, [giveBack, userId])

  // サイドバーなど、いま出ている画面にも、行った結果を反映する
  const refreshed = useRef(0)
  useEffect(() => {
    if (busy || refreshed.current === acted) return
    refreshed.current = acted
    router.refresh()
  }, [acted, busy, router])

  // 来たときに見えている所（確認の枠の先頭か、「中止」の行の下）に出す
  const heldNotice = held && <p role="status">前の頼みが途中です。終わってから「頼む」を押してください。</p>
  const { log, box, tail } = useFollowChat({ items: chat.items, confirm: chat.confirm, streaming, busy })
  // 開いた直後の位置合わせのあとで出るので、もう一度、見える所まで動かす
  useEffect(() => {
    if (held) tail.current?.scrollIntoView({ block: 'nearest' })
  }, [held, tail])

  function reset() {
    discardFiles(attachable, getChatStore(userId).reset())
    setConversation((count) => count + 1)
    setWaiting(false)
    setHeld(false)
  }
  useEffect(() => {
    if (conversation > 0) input.current?.focus()
  }, [conversation])

  return (
    <div className="chat">
      {chat.items.length === 0 && (
        <p>{attachable.photos === 'post' ? '予定の登録・日程調整・活動報告などができます。報告の写真と動画も、ここで選べます。' : '予定の確認・出欠の回答・日程調整などができます。'}削除はできません。</p>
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
      {chat.confirm && <ConfirmBox ref={box} confirm={chat.confirm} busy={busy} notice={heldNotice} onDecide={(approved) => chat.confirm && void send({ type: 'decision', approved, digest: chat.confirm.digest })} />}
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
        {!chat.confirm && (busy || canResume(chat)) && heldNotice}
      </div>

      <AskForm
        key={conversation}
        text={text}
        onText={setText}
        input={input}
        ready={ready}
        busy={busy}
        waiting={waiting}
        onWaiting={setWaiting}
        attachable={attachable}
        tray={chat.tray}
        sent={chat.files}
        onPick={(file) => getChatStore(userId).pick(file)}
        onUnpick={(url) => discardFiles(attachable, getChatStore(userId).unpick(url))}
        onAsk={(value) => {
          setHeld(false)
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
      <UsageMeter usage={shown} />
      {children}

      <ExampleList
        // 会話が始まったら畳み、新しい会話でまた開く
        key={chat.items.length === 0 ? 'new' : 'talking'}
        open={chat.items.length === 0}
        topics={examples}
        // 写真・動画の送信を待っている頼みの文章を、書き換えてしまわないようにする
        disabled={!ready || waiting}
        onChoose={(request) => {
          setHeld(false)
          // 入力欄に入ってからでないと、書き換えるところを選べない
          flushSync(() => setText(request))
          focusBlank(input.current)
        }}
      />
    </div>
  )
}
