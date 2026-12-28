'use client'

import type { MouseEvent, ToggleEvent } from 'react'
import { NO, splitQuestion, type Question } from './ask'

type Props = {
  /** 窓を開くボタンの popoverTarget に渡すもの */
  id: string
  question: Question
  /** 進めるボタンで送る名前と値 */
  name?: string
  value?: string
}

/** popover を知らないブラウザ（iOS 16 まで）では、印を付けて開け閉めする（CSS の .ask-cover[data-open]） */
export function toggleWithoutPopover(id: string): void {
  if (!('popover' in HTMLElement.prototype)) document.getElementById(id)?.toggleAttribute('data-open')
}

/**
 * 送信ボタンの前に出す、確認の窓。フォームの中に置く。
 * 開くのも閉じるのもブラウザの標準の機能（popover）なので、画面を動かすプログラムが届いていなくても使える。
 * `<p>` の中にも置けるように、すべて `<span>` で作る
 */
export function SubmitQuestion({ id, question, name, value }: Props) {
  const { title, detail } = splitQuestion(question.text)

  // Enter を押し続けても進まないように、進めないほうを選んでおく
  const focusCancel = (event: ToggleEvent<HTMLElement>) => {
    if (event.newState === 'open') event.currentTarget.querySelector<HTMLButtonElement>('button[type="button"]')?.focus()
  }
  // 送ったら閉じる。送信ボタンの popoverTarget は、ブラウザが働かせない
  const close = (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover?.()
    toggleWithoutPopover(id)
  }

  return (
    <span id={id} popover="auto" role="alertdialog" aria-label={title} className="ask-cover" onToggle={focusCancel}>
      <span className="ask">
        <span className="ask-title">{title}</span>
        {detail && <span className="ask-text">{detail}</span>}
        <span className="button-row">
          <button type="submit" className="btn btn-primary" name={name} value={value} onClick={close}>
            {question.yes}
          </button>
          <button type="button" className="btn" popoverTarget={id} popoverTargetAction="hide" onClick={() => toggleWithoutPopover(id)}>
            {question.no ?? NO}
          </button>
        </span>
      </span>
    </span>
  )
}
