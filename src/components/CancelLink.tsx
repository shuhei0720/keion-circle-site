'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { MouseEvent } from 'react'
import { useFormStatus } from 'react-dom'
import { ask } from './ask'
import { useKeepInput } from './KeepInput'

/** 活動報告の「キャンセル」と同じ聞き方 */
export const DISCARD_QUESTION = { text: '書きかけを消して戻りますか？', yes: '消して戻る', no: '書き続ける' }

/**
 * フォームの「キャンセル」。端末に残した入力の続きを消して戻る。
 * 送るボタンのすぐ隣にあるので、変えた欄があるときは、消す前に確かめる（押しまちがえると、開き直しても戻らない）
 */
export function CancelLink({ href }: { href: string }) {
  const { finish, written } = useKeepInput()
  const router = useRouter()
  const { pending } = useFormStatus()
  const onClick = async (event: MouseEvent) => {
    // 新しいタブで開くときは、この画面が残る
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    // 送っている途中は聞かない（聞いている間に保存が済んで、移った先に窓が残る）
    if (!written() || pending) return finish()
    event.preventDefault()
    if (!(await ask(DISCARD_QUESTION, event))) return
    finish()
    router.push(href)
  }
  return (
    <Link href={href} onClick={onClick}>
      キャンセル
    </Link>
  )
}
