'use client'

import { useRouter } from 'next/navigation'
import { handOverAsk } from '../assistant.client'

type Props = {
  userId: string
  /** AI に渡す文 */
  request: string
}

/**
 * 決まった頼みを渡す「AIに頼む」。押すと AI の画面へ移って、その頼みがそのまま始まる。
 * リンクにはしない（画面の準備が終わる前に押したときと、新しいタブで開いたときに、頼みが渡らず空の画面が開くため）
 */
export function AskButton({ userId, request }: Props) {
  const router = useRouter()
  return (
    // 同じ文字のボタンが並ぶので、どの頼みかを読み上げで聞き分けられるようにする
    <button
      type="button"
      className="btn btn-small"
      aria-label={`AIに頼む: ${request}`}
      onClick={() => {
        handOverAsk(userId, request)
        router.push('/assistant')
      }}
    >
      AIに頼む
    </button>
  )
}
