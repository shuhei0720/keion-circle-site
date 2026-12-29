'use client'

import { useSyncExternalStore, type ComponentProps } from 'react'

const noSubscribe = () => () => {}

/**
 * はじめから文の入っている、複数行の欄。
 * React は、サーバーで描いた画面の準備をするときに、この欄をはじめの文（defaultValue）へ戻す。準備の前に打った文が消えるので、
 * 準備の間だけ、いま欄に入っている文を、はじめの文として渡す。本当のはじめの文は data-was に置く（src/lib/changed-fields.ts が読む）
 */
export function TextArea({ id, defaultValue, ...props }: ComponentProps<'textarea'> & { id: string; defaultValue: string }) {
  const preparing = useSyncExternalStore(noSubscribe, () => false, () => true)
  const typed = preparing && typeof document !== 'undefined' ? (document.getElementById(id) as HTMLTextAreaElement | null)?.value : undefined
  return <textarea id={id} defaultValue={typed ?? defaultValue} data-was={preparing ? defaultValue : undefined} {...props} />
}
