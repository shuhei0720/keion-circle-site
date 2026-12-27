'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { useStayAwake } from '@/features/media/components/useStayAwake'
import { useUploadQueue } from '@/features/media/components/useUploadQueue'
import { MAX_TEXT, nextBlank } from '../assistant.logic'
import type { PickedFile } from '../assistant.client'
import type { ChatFile } from '../assistant.types'
import { FilePicker, type Attachable } from './FilePicker'
import { focusBlank } from './focus-blank'

type Props = {
  text: string
  onText: (text: string) => void
  input: RefObject<HTMLTextAreaElement | null>
  /** 会話を読み出し終えたか */
  ready: boolean
  /** AI が動いているか */
  busy: boolean
  /** 写真・動画の送信が終わるのを待って、頼もうとしているか */
  waiting: boolean
  onWaiting: (waiting: boolean) => void
  attachable: Attachable
  tray: PickedFile[]
  sent: ChatFile[]
  onPick: (file: PickedFile) => void
  onUnpick: (url: string) => void
  onAsk: (text: string) => void
  /** 「頼む」の隣に置くもの */
  children?: ReactNode
}

/** 頼みごとの入力欄。写真と動画を一緒に選べる */
export function AskForm({ text, onText, input, ready, busy, waiting, onWaiting, attachable, tray, sent, onPick, onUnpick, onAsk, children }: Props) {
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

  const empty = !text.trim() && tray.length === 0 && !uploads.busy

  function ask() {
    const value = input.current?.value.trim() ?? ''
    onText('')
    onAsk(value)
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
    event.currentTarget.form?.requestSubmit()
  }

  return (
    <form
      className="chat-form"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <label htmlFor="assistant-text">頼みたいこと</label>
      <textarea id="assistant-text" ref={input} rows={3} maxLength={MAX_TEXT} value={text} onChange={(event) => onText(event.target.value)} onKeyDown={onKeyDown} />
      {nextBlank(text) && (
        <button type="button" className="btn btn-small" onClick={() => focusBlank(input.current, input.current?.selectionEnd)}>
          次の〇〇へ
        </button>
      )}
      <FilePicker attachable={attachable} uploads={uploads} tray={tray} sent={sent} onPick={onPick} onUnpick={onUnpick} onCancel={cancelUpload} />
      {waiting && (
        <p className="note" role="status">
          写真・動画の送信が終わったら頼みます。{' '}
          <button type="button" className="linklike" onClick={cancelWaiting}>
            取り消す
          </button>
        </p>
      )}
      {!waiting && uploads.items.some((item) => held.includes(item.id)) && (
        <p className="note-error" role="alert">
          送れなかったものがあるため、まだ頼んでいません。{empty ? '選び直してください。' : 'もう一度「頼む」を押すと、送れた分で頼みます。'}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="btn btn-primary" disabled={!ready || busy || waiting || empty}>
          頼む
        </button>
        {children}
      </div>
    </form>
  )
}
