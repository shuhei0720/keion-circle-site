import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

/**
 * 欄の値だけでは表せない中身（増やした行など）を、入力の続き（KeepInput）に入れる。戻り値は、フォームの中に置く隠し項目の属性。
 * 名前が無いので、送られない
 * @param onResume 続きを受け取る。端末から読んだ値なので、形を確かめてから使う
 */
export function useKeptState(key: string, state: unknown, onResume: (kept: unknown) => void) {
  const ref = useRef<HTMLInputElement>(null)
  const now = JSON.stringify(state)
  const [opened] = useState(now)
  const value = now === opened ? '' : now
  const resume = useEffectEvent(() => {
    const kept = ref.current?.value
    if (!kept || kept === value) return
    // 使えない値だったときに、欄に残さない
    ref.current!.value = value
    try {
      onResume(JSON.parse(kept))
    } catch {
      // 壊れた値は使わない
    }
  })
  useLayoutEffect(() => resume(), [])
  return { ref, type: 'hidden', 'data-keep': key, autoComplete: 'off', value } as const
}
