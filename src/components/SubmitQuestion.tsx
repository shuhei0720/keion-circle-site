'use client'

import type { MouseEvent, ToggleEvent } from 'react'
import { NO, splitQuestion, type Question } from './ask'
import { isDoubleTap } from './double-tap'

type Props = {
  /** 窓を開くボタンの popoverTarget に渡すもの */
  id: string
  question: Question
  /** 進めるボタンで送る名前と値 */
  name?: string
  value?: string
  /** 送信中など、送れない間。欄の Enter でも送らない */
  disabled?: boolean
}

/** popover を知らないブラウザ（iOS 16 まで）では、印を付けて開け閉めする（CSS の .ask-cover[data-open]） */
export function toggleWithoutPopover(id: string): void {
  if (!('popover' in HTMLElement.prototype)) document.getElementById(id)?.toggleAttribute('data-open')
}

/** 窓が開いているか。popover を知らないブラウザでは、付けた印で見る */
const isOpen = (box: HTMLElement): boolean => ('popover' in HTMLElement.prototype ? box.matches(':popover-open') : box.hasAttribute('data-open'))

/**
 * 送信ボタンの前に出す、確認の窓。フォームの中に置く。
 * 開くのも閉じるのもブラウザの標準の機能（popover）なので、画面を動かすプログラムが届いていなくても使える。
 * `<p>` の中にも置けるように、すべて `<span>` で作る
 */
export function SubmitQuestion({ id, question, name, value, disabled }: Props) {
  const { title, detail } = splitQuestion(question.text)

  // Enter を押し続けても進まないように、進めないほうを選んでおく
  const focusCancel = (event: ToggleEvent<HTMLElement>) => {
    if (event.newState === 'open') event.currentTarget.querySelector<HTMLButtonElement>('button[type="button"]')?.focus()
  }
  const proceed = (event: MouseEvent<HTMLButtonElement>) => {
    if (isDoubleTap(event)) return event.preventDefault()
    const box = event.currentTarget.closest<HTMLElement>('[popover]')!
    // 欄の Enter で送ろうとすると、ブラウザは、フォームの最初の送信ボタン（閉じた窓の中の、このボタン）を押したことにする。送らずに、窓を開いて聞く
    if (!isOpen(box)) {
      event.preventDefault()
      if (event.currentTarget.form?.reportValidity() === false) return
      box.showPopover?.()
    } else {
      // 送ったら閉じる。送信ボタンの popoverTarget は、ブラウザが働かせない
      box.hidePopover?.()
    }
    toggleWithoutPopover(id)
  }
  const stay = (event: MouseEvent<HTMLButtonElement>) => {
    if (isDoubleTap(event)) return event.preventDefault()
    toggleWithoutPopover(id)
  }

  return (
    <span id={id} popover="auto" role="alertdialog" aria-label={title} className="ask-cover" onToggle={focusCancel}>
      <span className="ask">
        <span className="ask-title">{title}</span>
        {detail && <span className="ask-text">{detail}</span>}
        <span className="button-row">
          <button type="submit" className="btn btn-primary" name={name} value={value} disabled={disabled} onClick={proceed}>
            {question.yes}
          </button>
          <button type="button" className="btn" popoverTarget={id} popoverTargetAction="hide" onClick={stay}>
            {question.no ?? NO}
          </button>
        </span>
      </span>
    </span>
  )
}
