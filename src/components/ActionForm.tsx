'use client'

import { UNSURE, keepPageOnFailure } from './keepPageOnFailure'

type Props = {
  /** 押したら送る Server Action。結果は返さない（失敗はサーバー側が投げる） */
  action: () => Promise<void>
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
}

/** ボタン1つの操作（削除・中止など）のフォーム。`<form action>` と違い、通信が切れてもエラー画面に変わらない */
export function ActionForm({ action, ...form }: Props) {
  return <form {...form} action={() => keepPageOnFailure(action, UNSURE)} />
}
