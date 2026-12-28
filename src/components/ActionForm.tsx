'use client'

import { useTransition, type FormEvent } from 'react'
import { UNSURE, keepPageOnFailure } from './keepPageOnFailure'

type Props = {
  /** 押したら送る Server Action。結果は返さない（失敗はサーバー側が投げる） */
  action: () => Promise<void>
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}

/**
 * ボタン1つの操作（削除・中止など）のフォーム。`<form action>` だけと違い、通信が切れてもエラー画面に変わらない。
 * action には Server Action をそのまま渡す。画面を動かすプログラムが届いていないときは、ブラウザの標準の送信で動く
 * （関数で包んで渡すと、プログラムが届くまで何も起きない）
 */
export function ActionForm({ action, ...form }: Props) {
  // react から直接 import する startTransition だと、サーバーの中での失敗が、エラー画面に出ずに消える
  const [, startTransition] = useTransition()
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    startTransition(() => keepPageOnFailure(action, UNSURE))
  }
  return <form {...form} action={action} onSubmit={onSubmit} />
}
