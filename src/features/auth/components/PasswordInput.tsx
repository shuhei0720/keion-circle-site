'use client'

import { useEffect, useRef, useState } from 'react'

type Props = {
  id: string
  minLength?: number
  /** 端末に保存したパスワードを出すか（current-password）、新しく作るか（new-password） */
  autoComplete: 'current-password' | 'new-password'
}

/** パスワードの欄。「表示」で、打った文字を確かめられる */
export function PasswordInput({ id, minLength, autoComplete }: Props) {
  const [shown, setShown] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // 送るときは隠す。文字の欄のままだと、端末がパスワードとして保存しないことがある
  useEffect(() => {
    const form = input.current?.form
    const hide = () => setShown(false)
    form?.addEventListener('submit', hide)
    return () => form?.removeEventListener('submit', hide)
  }, [])
  return (
    <span className="password-input">
      <input
        ref={input}
        id={id}
        name="password"
        type={shown ? 'text' : 'password'}
        required
        minLength={minLength}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <button type="button" className="btn btn-small" aria-controls={id} onClick={() => setShown(!shown)}>
        {shown ? '隠す' : '表示'}
      </button>
    </span>
  )
}
