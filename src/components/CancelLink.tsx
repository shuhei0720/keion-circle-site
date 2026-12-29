'use client'

import Link from 'next/link'
import type { MouseEvent } from 'react'
import { useKeepInput } from './KeepInput'

/** フォームの「キャンセル」。端末に残した入力の続きを消して戻る */
export function CancelLink({ href }: { href: string }) {
  const { finish } = useKeepInput()
  const onClick = (event: MouseEvent) => {
    // 新しいタブで開くときは、この画面が残る
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) finish()
  }
  return (
    <Link href={href} onClick={onClick}>
      キャンセル
    </Link>
  )
}
