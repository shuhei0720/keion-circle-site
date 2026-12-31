'use client'

// 「月ごとの予定」のページが読んだ、その月の予定のある日を、サイドバーのカレンダーへ渡す（ブラウザの中だけの状態）。
// カレンダーは、すべてのページを包む枠の中にあり、サイトの中でページを移っても作り直されない。枠が読んであるのは、今月から3か月ぶんだけ
import type { DayLink } from './calendar.logic'

export type MonthLinks = { month: string; links: DayLink[] }

let shown: MonthLinks | null = null
const listeners = new Set<() => void>()

function set(next: MonthLinks | null): void {
  shown = next
  listeners.forEach((listener) => listener())
}

export const showMonthLinks = (next: MonthLinks) => set(next)

/** ページを離れたときに片付ける。もう別の月に替わっていたら、何もしない */
export function hideMonthLinks(mine: MonthLinks): void {
  if (shown === mine) set(null)
}

export const currentMonthLinks = () => shown
export const noMonthLinks = () => null

export function subscribeMonthLinks(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
