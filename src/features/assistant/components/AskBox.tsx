'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { handOverAsk } from '../assistant.client'
import { MAX_TEXT } from '../assistant.logic'

/** ホームに置く、1行の入力欄。頼むと AI の画面へ移って、そのまま進む */
export function AskBox({ userId }: { userId: string }) {
  const router = useRouter()
  const [text, setText] = useState('')
  return (
    <form
      className="ask-box"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim()) handOverAsk(userId, text.trim())
        router.push('/assistant')
      }}
    >
      <label htmlFor="ask-text" className="sr-only">
        AIに頼みたいこと
      </label>
      <input id="ask-text" type="text" maxLength={MAX_TEXT} value={text} placeholder="例: 今やることある？" onChange={(event) => setText(event.target.value)} />
      <button type="submit" className="btn">
        AIに頼む
      </button>
    </form>
  )
}
