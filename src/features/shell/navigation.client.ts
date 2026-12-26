'use client'

// 「いま、別のページへ移っている途中か」を、メニュー・弦・本文の動きで共有する（ブラウザの中だけの状態）。

export type Waiting = {
  /** 行き先（`/schedule` など） */
  href: string
  /** 押した場所の横位置（画面の左端から px）。キーボードで押したときは null */
  x: number | null
}

/** 移動が終わった知らせを受け取れなかったときに、待つのをやめるまでの時間 */
const GIVE_UP_MS = 15_000

let waiting: Waiting | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function set(next: Waiting | null): void {
  clearTimeout(timer)
  if (next) timer = setTimeout(() => set(null), GIVE_UP_MS)
  if (waiting === next) return
  waiting = next
  listeners.forEach((listener) => listener())
}

export const startWaiting = (next: Waiting) => set(next)
export const finishWaiting = () => set(null)
export const currentWaiting = () => waiting
export const noWaiting = () => null

export function subscribeWaiting(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 動きを出してよいか（端末の「動きを減らす」設定を尊重する） */
export function motionAllowed(): boolean {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
