'use client'

import { useFormStatus } from 'react-dom'

type Props = {
  children: React.ReactNode
  className?: string
  /** 送信中に表示する文字 */
  pendingLabel?: string
  /** 押したときに確認する文面。キャンセルしたら送信しない */
  confirm?: string
  name?: string
  value?: string
  disabled?: boolean
}

/** フォームの送信ボタン。送信中は押せなくして、二重送信を防ぐ */
export function SubmitButton({ children, className = 'btn', pendingLabel, confirm, name, value, disabled }: Props) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      className={className}
      name={name}
      value={value}
      disabled={pending || disabled}
      onClick={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault()
      }}
    >
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  )
}
