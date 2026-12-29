'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react'
import { useStayAwake } from '@/features/media/components/useStayAwake'
import { useUploadQueue } from '@/features/media/components/useUploadQueue'
import type { PendingQuestion, PickedFile } from '../assistant.client'
import { MAX_TEXT } from '../assistant.logic'
import type { ChatFile } from '../assistant.types'
import { answersAtOnce, answersOf, asksForFiles, canAnswer, hasOwnFields } from '../questions.logic'
import { FilePicker, type Attachable } from './FilePicker'
import { LateButton } from './LateButton'
import { QuestionFields, type Chosen } from './QuestionFields'

type Props = {
  text: string
  onText: (text: string) => void
  input: RefObject<HTMLTextAreaElement | null>
  /** 会話を読み出し終えたか */
  ready: boolean
  /** AI が動いているか */
  busy: boolean
  /** 「中止」を押し始めた */
  onStopDown: () => void
  onStop: () => void
  /** 写真・動画の送信が終わるのを待って、頼もうとしているか */
  waiting: boolean
  onWaiting: (waiting: boolean) => void
  attachable: Attachable
  tray: PickedFile[]
  sent: ChatFile[]
  /** 答えを待っている質問 */
  question: PendingQuestion | null
  questionRef: Ref<HTMLDivElement>
  onPick: (file: PickedFile) => void
  onUnpick: (url: string) => void
  /** 質問の答えを選んだ・書いた */
  onChoose: (chosen: Chosen) => void
  onAsk: (text: string) => void
  /** 「頼む」の隣に置くもの */
  children?: ReactNode
}

/** 頼みごとの入力欄。写真と動画を一緒に選べる。AI に聞かれている間は、答える欄になる */
export function AskForm({ text, onText, input, ready, busy, onStopDown, onStop, waiting, onWaiting, attachable, tray, sent, question, questionRef, onPick, onUnpick, onChoose, onAsk, children }: Props) {
  const uploads = useUploadQueue<{ kind: 'photo' | 'video' }>()
  /** 送れなかったものがあると知らせて止めたときの、送れなかったもの */
  const [held, setHeld] = useState<number[]>([])
  // 待つのをやめたら番号を進める。前の番号で待っていた分は、頼まずに終わる
  const turn = useRef(0)
  useEffect(
    () => () => {
      turn.current++
    },
    []
  )
  useStayAwake(uploads.busy)
  const button = question ? '答える' : '頼む'

  const written = text.trim() !== ''
  const attached = tray.length > 0 || uploads.busy
  // 日や場所を聞かれているだけのときは、写真と動画の欄を出さない。「答える」が画面の外へ押し出されるため
  const files = !question || asksForFiles(question.questions) || tray.length > 0 || uploads.items.some((item) => item.state !== 'done')
  const ownFields = question && hasOwnFields(question.questions)
  const empty = question ? !canAnswer(question.questions, answersOf(question), { written, attached }) : !written && !attached

  function ask() {
    const value = input.current?.value.trim() ?? ''
    onText('')
    onAsk(value)
  }

  function choose(next: Chosen, pressed: boolean) {
    // 1つ選べば答えになる質問では、押したらそのまま送る（送れずに戻ったあと、同じものを押したときも）。書きかけや写真があるときは、「答える」を待つ
    const atOnce = question && pressed && !written && !question.typed?.[0]?.trim() && !attached && answersAtOnce(question.questions)
    if (!atOnce || next.given[0].length > 0) onChoose(next)
    if (atOnce) onAsk('')
  }

  async function submit() {
    if (!ready || busy || waiting || empty) return
    const mine = ++turn.current
    if (uploads.busy) onWaiting(true)
    const failed = await uploads.settled()
    if (mine !== turn.current) return
    onWaiting(false)
    // 送れなかったものがあるときは、そのまま進めずに知らせる。知らせたあとにもう一度押されたら、送れた分で頼む
    if (failed.some((id) => !held.includes(id))) return setHeld(failed)
    failed.forEach(uploads.remove)
    ask()
  }

  function cancelWaiting() {
    turn.current++
    onWaiting(false)
  }

  /** 待っている間に外したときは、残りだけで頼んでしまわないように、待つのもやめる */
  function cancelUpload(id: number) {
    cancelWaiting()
    uploads.remove(id)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // 変換を確定する Enter では送らない（Mac の Safari は、確定の Enter を keyCode 229 で知らせる）。スマホの Enter は改行のままにする
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229 || !window.matchMedia('(pointer: fine)').matches) return
    event.preventDefault()
    // 空のままの Enter では送らない。任意の質問だけのとき、何も答えないまま送られてしまう
    if (written) event.currentTarget.form?.requestSubmit()
  }

  return (
    <form
      className="chat-form"
      data-busy={busy || undefined}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      {question && (
        <div ref={questionRef} role="group" aria-label="AIからの質問" tabIndex={-1} className="chat-questions">
          <QuestionFields question={question} disabled={busy || waiting} onChange={choose} />
        </div>
      )}
      <label htmlFor="assistant-text">{!question ? '頼みたいこと' : ownFields ? 'ほかに伝えること' : '答え'}</label>
      <textarea id="assistant-text" ref={input} data-keep="text" data-written={written || undefined} rows={ownFields ? 2 : 3} maxLength={MAX_TEXT} value={text} onChange={(event) => onText(event.target.value)} onKeyDown={onKeyDown} />
      {/* 外さずに隠す。AI が考えている間に開いた選ぶ画面から、質問が届いたあとに写真が渡ってくることがある */}
      <div hidden={!files}>
        <FilePicker attachable={attachable} uploads={uploads} tray={tray} sent={sent} onPick={onPick} onUnpick={onUnpick} onCancel={cancelUpload} />
      </div>
      {waiting && (
        <p className="note" role="status">
          写真・動画の送信が終わったら送ります。{' '}
          <button type="button" className="linklike" onClick={cancelWaiting}>
            取り消す
          </button>
        </p>
      )}
      {!waiting && uploads.items.some((item) => held.includes(item.id)) && (
        <p className="note-error" role="alert">
          送れなかったものがあるため、まだ頼んでいません。{empty ? '選び直してください。' : `もう一度「${button}」を押すと、送れた分で頼みます。`}
        </p>
      )}
      <div className="button-row">
        {busy ? (
          <LateButton key="stop" type="button" className="btn" onPointerDown={onStopDown} onClick={onStop}>
            中止
          </LateButton>
        ) : (
          <LateButton key="ask" type="submit" className="btn btn-primary" disabled={!ready || waiting || empty}>
            {button}
          </LateButton>
        )}
        {children}
      </div>
    </form>
  )
}
