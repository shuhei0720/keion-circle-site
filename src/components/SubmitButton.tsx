'use client'

import { useId } from 'react'
import { useFormStatus } from 'react-dom'
import { SoundBars } from './SoundBars'
import { SubmitQuestion, toggleWithoutPopover } from './SubmitQuestion'
import type { Question } from './ask'

type Props = {
  children: React.ReactNode
  className?: string
  /** 送信中に表示する文字 */
  pendingLabel?: string
  /** 送る前に確かめること。キャンセルしたら送信しない。文字を打つ欄のあるフォームでは使わない（欄で Enter を押すと、確かめずに送られる） */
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
      <button type="submit" name={name} value={value} {...look}>
        {label}
      </button>
    )
  }
  return (
    <>
      <button type="button" popoverTarget={boxId} onClick={() => toggleWithoutPopover(boxId)} {...look}>
        {label}
      </button>
      <SubmitQuestion id={boxId} question={confirm} name={name} value={value} />
    </>
  )
}
