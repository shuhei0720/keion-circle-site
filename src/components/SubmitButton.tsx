'use client'

import { useId } from 'react'
import { useFormStatus } from 'react-dom'
import { SoundBars } from './SoundBars'
import { SubmitQuestion, toggleWithoutPopover } from './SubmitQuestion'
import type { Question } from './ask'
import { isDoubleTap, useCountFromReply } from './double-tap'

type Props = {
  children: React.ReactNode
  className?: string
  /** 送信中に表示する文字 */
  pendingLabel?: string
  /** 送る前に確かめること。キャンセルしたら送信しない。欄の Enter で送ろうとしたときも、送らずに聞く（画面の準備が済んでから。その前は、ブラウザがそのまま送る） */
  confirm?: Question
  name?: string
  value?: string
  disabled?: boolean
  /** 見た目の文字だけでは何のボタンか分からないときの、読み上げ用の名前 */
  ariaLabel?: string
}

/** フォームの送信ボタン。送信中は押せなくして、二重送信を防ぐ */
export function SubmitButton({ children, className = 'btn', pendingLabel, confirm, name, value, disabled, ariaLabel }: Props) {
  const { pending } = useFormStatus()
  useCountFromReply(pending)
  const boxId = useId()
  const look = { className, disabled: pending || disabled, 'aria-label': ariaLabel }
  const label =
    pending && pendingLabel ? (
      <>
        <SoundBars /> {pendingLabel}
      </>
    ) : (
      children
    )

  if (!confirm) {
    return (
      <button type="submit" name={name} value={value} onClick={(event) => isDoubleTap(event) && event.preventDefault()} {...look}>
        {label}
      </button>
    )
  }
  return (
    <>
      <button
        type="button"
        popoverTarget={boxId}
        onClick={(event) => {
          if (isDoubleTap(event)) return event.preventDefault()
          // 必須の欄が空のまま「はい」と答えさせない。先に、ブラウザの知らせを出す（窓は開かない）
          if (event.currentTarget.form?.reportValidity() === false) return event.preventDefault()
          toggleWithoutPopover(boxId)
        }}
        {...look}
      >
        {label}
      </button>
      <SubmitQuestion id={boxId} question={confirm} name={name} value={value} disabled={look.disabled} />
    </>
  )
}
