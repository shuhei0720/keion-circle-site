'use client'

import { useRouter } from 'next/navigation'
import { useRef } from 'react'
import { useKeepInput } from '@/components/KeepInput'
import { handOverAsk } from '../assistant.client'
import { MAX_TEXT } from '../assistant.logic'

/** ホームに置く、1行の入力欄。頼むと AI の画面へ移って、そのまま進む */
export function AskBox({ userId }: { userId: string }) {
  const router = useRouter()
  const { finish } = useKeepInput()
  // 画面の状態として持つと、画面の準備が終わる前に打った分を失う。頼むときに、欄から読む
  const input = useRef<HTMLInputElement>(null)
  return (
    <form
      className="ask-box"
      onSubmit={(event) => {
        event.preventDefault()
        const text = input.current!.value.trim()
        if (text) handOverAsk(userId, text)
        finish()
        router.push('/assistant')
      }}
    >
      <label htmlFor="ask-text" className="sr-only">
        AIに頼みたいこと
      </label>
      <input ref={input} id="ask-text" data-keep="text" type="text" maxLength={MAX_TEXT} placeholder="例: 今やることある？" />
      <button type="submit" className="btn">
        AIに頼む
      </button>
    </form>
  )
}
