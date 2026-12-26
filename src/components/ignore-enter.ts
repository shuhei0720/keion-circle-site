import type { KeyboardEvent } from 'react'

const PRESSABLE = new Set(['file', 'submit', 'button', 'reset'])

/**
 * 1行の入力欄の Enter で、フォームを送らない（form の onKeyDown に渡す）。
 * 送ると全員にお知らせメールが届くフォームで使う。書いている途中の Enter で公開・登録されるのを防ぐ。
 */
export function ignoreEnter(event: KeyboardEvent<HTMLFormElement>): void {
  // 変換を確定する Enter には触らない（Mac の Safari は、確定の Enter を keyCode 229 で知らせる）
  if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
  if (event.target instanceof HTMLInputElement && !PRESSABLE.has(event.target.type)) event.preventDefault()
}
