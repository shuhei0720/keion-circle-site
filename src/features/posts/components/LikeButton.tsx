'use client'

import { useOptimistic } from 'react'
import { useFormStatus } from 'react-dom'
import { isDoubleTap, useCountFromReply } from '@/components/double-tap'
import { keepPageOnFailure } from '@/components/keepPageOnFailure'
import { setLikeAction } from '../posts.actions'

type Props = {
  postId: string
  liked: boolean
  count: number
  /** 一覧に置くとき。投稿者やコメントの数と並べる */
  inList?: boolean
}

function Button({ liked, count }: Pick<Props, 'liked' | 'count'>) {
  const { pending } = useFormStatus()
  useCountFromReply(pending)
  function press(event: React.MouseEvent<HTMLButtonElement>) {
    // 送信中に押した分は、覚えさせない（「いいね済み」を押したと覚えると、返事のあとの続け押しが、同じボタンの続け押しに見える）
    if (pending || isDoubleTap(event)) event.preventDefault()
  }
  return (
    <button type="submit" className={liked ? 'btn like on' : 'btn like'} aria-pressed={liked} aria-disabled={pending} onClick={press}>
      {/* ギターのピックの形 */}
      <svg className="pick" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <path d="M10 18.2C6.6 15.6 2 9.6 2 5.6 2 2.9 5.6 1.8 10 1.8s8 1.1 8 3.8c0 4-4.6 10-8 12.6Z" />
      </svg>
      {liked ? 'いいね済み' : 'いいね！'} ({count})
    </button>
  )
}

/**
 * いいね。押した瞬間に変わり、保存に失敗したら元に戻る。
 * フォームの送信にしておくと、画面の準備が終わる前に押した分も、React が覚えておいて送ってくれる（onClick だけだと消える）
 */
export function LikeButton({ postId, liked, count, inList }: Props) {
  const [shown, setShown] = useOptimistic({ liked, count })
  async function toggle() {
    const next = !shown.liked
    setShown({ liked: next, count: count + (next ? 1 : -1) })
    await keepPageOnFailure(() => setLikeAction(postId, next))
  }
  return (
    <form action={toggle} className={inList ? 'like-in-list' : undefined}>
      <Button {...shown} />
    </form>
  )
}
