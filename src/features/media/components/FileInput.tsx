'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { clearPicking, markPicking } from './picking-mark'
import { useIsIPhone } from './useIsIPhone'
import { prepareStayAwake } from './useStayAwake'

type Props = {
  id: string
  /** 選ぶもの（写真か動画） */
  noun: '写真' | '動画'
  accept: string
  multiple?: boolean
  disabled?: boolean
  className?: string
  /** ボタンの字。渡すと、ブラウザの欄（選んだあとも「選択されていません」と出る）は隠して、このボタンだけを出す */
  button?: string
  /** ボタンの横に出す補足（「複数可」など） */
  hint?: string
  onFiles: (files: File[]) => void
}

/** picking: 選ぶ画面を開いてから届くまで / nothing: 届かなかった / reloaded: 選んでいる間に読み込み直された */
type Stage = 'idle' | 'picking' | 'nothing' | 'reloaded'

/**
 * 写真か動画を選ぶ欄。1つの欄で両方は選ばせない（iPhone は、1つでも用意に失敗すると全部を取り消す）。
 * iPhone は、選んだものを iCloud から取り寄せてからサイトに渡す。その間も、取り寄せに失敗して渡さなかったときも、
 * サイトには何も知らせない。何も起きていないように見えるので、いまの様子とやり直し方を出す。
 */
export function FileInput({ id, noun, accept, multiple = false, disabled, className, button, hint, onFiles }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<Stage>('idle')
  const isIPhone = useIsIPhone()

  const onCancel = useEffectEvent(() => {
    clearPicking(noun)
    setStage('nothing')
  })
  // iPhone は、前の結果を返すまで次の選ぶ画面を開かない。待っている間に押された欄には、何も知らせない。
  // ほかの欄に結果が返ったら、この欄は待っていないことにする
  const onOtherResult = useEffectEvent((event: Event) => {
    const other = event.target
    if (stage !== 'picking' || other === input.current || !(other instanceof HTMLInputElement) || other.type !== 'file') return
    clearPicking(noun)
    setStage('idle')
  })
  useEffect(() => {
    const element = input.current
    const form = element?.form
    // フォームを送ったら、前に選んだときの知らせは片付ける。選んでいる途中のものは残す
    const tidy = () => setStage((current) => (current === 'picking' ? current : 'idle'))
    // React の onCancel は <dialog> 用で、この欄の知らせを受け取れない
    element?.addEventListener('cancel', onCancel)
    form?.addEventListener('submit', tidy)
    document.addEventListener('change', onOtherResult, true)
    document.addEventListener('cancel', onOtherResult, true)
    return () => {
      element?.removeEventListener('cancel', onCancel)
      form?.removeEventListener('submit', tidy)
      document.removeEventListener('change', onOtherResult, true)
      document.removeEventListener('cancel', onOtherResult, true)
    }
  }, [])

  useEffect(() => {
    void Promise.resolve(clearPicking(noun)).then((marked) => marked && setStage('reloaded'))
    // 自分でほかのページへ移ったときは、印を残さない。端末に捨てられたときは、この知らせが来ない
    const forget = () => void clearPicking(noun)
    window.addEventListener('pagehide', forget)
    return () => {
      window.removeEventListener('pagehide', forget)
      forget()
    }
  }, [noun])

  /** 届いたものを受け取る。選ぶ画面からも、落としたときも、ここを通る（前の知らせを片付けてから渡す） */
  const receive = (files: File[]) => {
    clearPicking(noun)
    setStage(files.length > 0 ? 'idle' : 'nothing')
    if (files.length > 0) onFiles(files)
  }

  // 遅い回線では、画面の準備が終わる前に選び終えられる。その知らせは届かないので、最初に1度だけ読む
  const receiveEarly = useEffectEvent(() => {
    const element = input.current!
    const files = [...(element.files ?? [])]
    if (files.length === 0) return
    element.value = ''
    receive(files)
  })
  useEffect(() => {
    // すぐに読むと、上の「読み込み直されました」が、あとから出てしまう
    const timer = setTimeout(() => receiveEarly())
    return () => clearTimeout(timer)
  }, [])

  const field = (
    <input
      ref={input}
      id={id}
      type="file"
      className={button ? 'sr-only' : className}
      aria-describedby={button && hint ? `${id}-hint` : undefined}
      accept={accept}
      multiple={multiple}
      disabled={disabled}
      onClick={() => {
        markPicking(noun)
        if (noun === '動画') prepareStayAwake()
        setStage('picking')
      }}
      onChange={(event) => {
        const files = [...(event.target.files ?? [])]
        event.target.value = ''
        receive(files)
      }}
    />
  )

  return (
    <>
      {button ? (
        // パソコンでは、ブラウザの欄と同じように、この行（ボタンと補足）へ落としても選べる。使えない間も受け止めて、ブラウザにファイルを開かせない
        <div
          className="file-pick"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            const files = [...event.dataTransfer.files]
            if (!disabled && files.length > 0) receive(multiple ? files : files.slice(0, 1))
          }}
        >
          {field}
          {/* 隠した欄の代わりに押す所 */}
          <label htmlFor={id} className="btn btn-small" aria-disabled={disabled || undefined}>
            {button}
          </label>
          {hint && (
            <span id={`${id}-hint`} className="hint">
              {hint}
            </span>
          )}
        </div>
      ) : (
        field
      )}
      {stage === 'reloaded' && (
        <p className="note-error" role="alert">
          {noun}を選んでいる間に、ページが読み込み直されました。もう一度選んでください。
        </p>
      )}
      {isIPhone && stage === 'picking' && (
        <p className="note" role="status">
          iPhone から{noun}が届くのを待っています。
          {/* 前の結果が返るまで、iPhone は同じタブで選ぶ画面をもう一度開かない（ページを読み込み直しても同じ） */}
          {noun === '写真' && '写真だけで1分待っても出ないときは、新しいタブでこのサイトを開いて選んでください。ホーム画面から開いているときは、アプリを終了して開き直してください。'}
        </p>
      )}
      {isIPhone && stage === 'nothing' && (
        <p className="note" role="status">
          {/* 1枚だけ選ぶ欄では「追加」が出ない。iOS の版によっては、確認の画面が出て「✓」を押すまで選び終わらない */}
          いまの操作では、{noun}は届いていません。
          {multiple ? '選んだあと、右上の「追加」か「✓」を押してください。' : '確認の画面が出たら、右上の「✓」を押してください。'}
          選ぶ画面は、ひとりでに閉じるまで待ってください。
          <br />
          選んだのに出ないときは、「写真」アプリで一度開いてから選び直してください。iCloud にあるものは、iPhone が取り寄せに失敗することがあります。
        </p>
      )}
    </>
  )
}
