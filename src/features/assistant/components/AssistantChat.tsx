'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { canResume, takeAsk, type ChatItem } from '../assistant.client'
import { INITIAL_SNAPSHOT, getChatStore } from '../assistant.store'
import type { AssistantRequest, Usage } from '../assistant.types'
import { answersOf } from '../questions.logic'
import { SoundBars } from '@/components/SoundBars'
import { AskForm } from './AskForm'
import { ConfirmBox } from './ConfirmBox'
import { discardFiles } from './discard-files'
import type { Attachable } from './FilePicker'
import { Reply } from './Reply'
import { UsageMeter } from './UsageMeter'
import { useFollowChat } from './useFollowChat'
import { useFreeze } from './useFreeze'

type Props = {
  userId: string
  /** 頼み方の例 */
  examples: string[]
  attachable: Attachable
  /** 画面を開いたときの使用量 */
  usage: Usage
  /** 送る前に読んでもらう注意 */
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

/** サイトにつながるか。画面の印（icon）を取りに行って確かめる */
const isOnline = () =>
  fetch('/icon.svg', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000) }).then(
    ({ ok }) => ok,
    () => false
  )

/** AI に頼みごとをする画面。会話はこのタブの中だけに置く */
export function AssistantChat({ userId, examples, attachable, usage, children }: Props) {
  const router = useRouter()
  const [text, setText] = useState('')
  // 「新しい会話」で入力欄を作り直し、前の会話で送っている途中のものと、頼むのを待っているものをやめる
  const [conversation, setConversation] = useState(0)
  const [waiting, setWaiting] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  // 遅い回線では、画面の準備が終わる前に書ける。React はそれを取り込まないので、最初に1度だけ読む
  useLayoutEffect(() => setText(input.current!.value), [])
  // 会話はブラウザにしか無いので、サーバーで描くときは空にしておく
  const subscribe = useCallback((listener: () => void) => getChatStore(userId).subscribe(listener), [userId])
  const latest = useSyncExternalStore(subscribe, () => getChatStore(userId).snapshot(), () => INITIAL_SNAPSHOT)
  const { shown: snapshot, freeze, thaw } = useFreeze(latest)
  const { chat, streaming, status, acted } = snapshot
  // 画面を開いたときの量と、頼んだあとに届いた量の、新しいほうを出す
  const shown = snapshot.usage && snapshot.usage.at > usage.at ? snapshot.usage : usage
  const ready = snapshot !== INITIAL_SNAPSHOT
  const busy = status !== null

  /** 送らなかった文章を、入力欄へ戻す。次の文章が入っていたら、その前に足す */
  const giveBack = useCallback((returned: string | null) => {
    if (returned) setText((written) => [returned, written].filter(Boolean).join('\n'))
  }, [])
  function send(request: AssistantRequest) {
    // スマホのキーボードを閉じる。開いたままだと、返事と「中止」がその下に隠れる
    if (window.matchMedia('(pointer: coarse)').matches) input.current?.blur()
    return getChatStore(userId).send(request).then(giveBack)
  }
  /** 例を頼む。欄に書いてあれば、一緒に送る（残しておくと、次の質問の答えに混ざる） */
  function askExample(request: string) {
    const written = text.trim()
    setText('')
    void send({ type: 'message', text: written ? `${request}\n${written}` : request })
  }

  /** ホームから来た頼みを、前の頼みが途中だったので送らずに、入力欄へ入れたか */
  const [held, setHeld] = useState(false)

  // ホームから来たときは、そのまま送る。頼んだ直後に読み込み直されていたら、文章を入力欄へ戻す
  useEffect(() => {
    const ask = takeAsk(userId)
    const store = getChatStore(userId)
    const unsent = store.takeUnsent()
    // 返事の最中は送れない。確認の枠や「再試行」が出ているときに送ると、途中の操作が取り消される。質問には、答えずに次を頼める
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
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  useEffect(() => {
    if (busy || refreshed.current === acted) return
    refreshed.current = acted
    // 電波が切れているときに読み直すと、会話の画面ごと「表示できませんでした」に変わる
    // 確かめている間にほかの画面へ移ったら、読み直さない
    void isOnline().then((online) => online && here.current && router.refresh())
  }, [acted, busy, router])

  // 来たときに見えている所（確認の枠の先頭か、いましていることの行の下）に出す
  const heldNotice = held && <p role="status">前の頼みが途中です。終わってから「頼む」を押してください。</p>
  const { log, box, questions, tail, showTail } = useFollowChat({ items: chat.items, confirm: chat.confirm ?? chat.question?.questions ?? null, streaming, busy, input })
  // 開いた直後の位置合わせのあとで出るので、もう一度、見える所まで動かす
  useEffect(() => {
    if (held) showTail()
  }, [held, showTail])

  function stop() {
    thaw()
    getChatStore(userId).stop()
  }

  function reset() {
    thaw()
    discardFiles(attachable, getChatStore(userId).reset())
    setConversation((count) => count + 1)
    setWaiting(false)
    setHeld(false)
    // 押し間違えて止めた例は、欄の先頭に戻っている。もう一度、例から選べるので消す
    const [first, ...written] = text.split('\n')
    if (examples.includes(first)) setText(written.join('\n'))
  }
  useEffect(() => {
    if (conversation > 0) input.current?.focus()
  }, [conversation])

  return (
    <div className="chat">
      {chat.items.length === 0 && (
        <>
          <p>押すと、そのまま頼みます。日付や場所は、あとでAIが聞きます。削除はできません。</p>
          <ul className="chat-examples" aria-label="例">
            {examples.map((request) => (
              <li key={request}>
                {/* 写真・動画の送信を待っている頼みがあるときは、先に送ってしまわないようにする */}
                <button type="button" className="btn" disabled={!ready || busy || waiting} onClick={() => askExample(request)}>
                  {request}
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
      {chat.confirm && <ConfirmBox ref={box} confirm={chat.confirm} busy={busy} notice={heldNotice} onDecide={(approved) => chat.confirm && void send({ type: 'decision', approved, digest: chat.confirm.digest })} />}
      <div ref={tail} className="chat-tail">
        <div role="status" className="chat-status">
          {busy && (
            <>
              <SoundBars /> {status}…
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
        onStopDown={freeze}
        onStop={stop}
        waiting={waiting}
        onWaiting={setWaiting}
        attachable={attachable}
        tray={chat.tray}
        sent={chat.files}
        question={chat.question}
        questionRef={questions}
        onPick={(file) => getChatStore(userId).pick(file)}
        onUnpick={(url) => discardFiles(attachable, getChatStore(userId).unpick(url))}
        onChoose={(chosen) => getChatStore(userId).choose(chosen)}
        onAsk={(value) => {
          setHeld(false)
          const { question, tray } = getChatStore(userId).snapshot().chat
          if (question) return void send({ type: 'answer', ...answersOf(question), text: value })
          // 送信を待つ間に、選んだものも文章も無くなっていることがある
          if (value || tray.length > 0) void send({ type: 'message', text: value })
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
    </div>
  )
}
