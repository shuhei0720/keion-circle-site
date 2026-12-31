'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useMemo, useSyncExternalStore } from 'react'
import { currentMonthLinks, noMonthLinks, subscribeMonthLinks } from '../calendar.client'
import type { DayLink } from '../calendar.logic'
import { calendarMonth } from '../shell.logic'
import { CalendarBox } from './CalendarBox'

type Props = {
  /** 今月（`2027-01` 形式） */
  month: string
  /** 今月から3か月ぶんの、予定のある日 */
  links: DayLink[]
  /** 今日（`2027-01-11` 形式） */
  today: string
}

/**
 * サイドバーのカレンダー。「月ごとの予定」を見ている間は、その月を出す（« » も、その月から動く）。
 * 枠（layout）は、開いている月を受け取れず、ページを移っても作り直されないので、ブラウザの側で月を決める
 */
export function SideCalendar({ month, links, today }: Props) {
  const fromPage = useSyncExternalStore(subscribeMonthLinks, currentMonthLinks, noMonthLinks)
  const shown = calendarMonth(usePathname(), { asked: useSearchParams().getAll('month'), page: fromPage?.month ?? null, current: month })
  // 見ている月の予定は、ページが読んだものを使う（枠が読んであるのは、今月から3か月ぶんだけ）
  const days = useMemo(() => new Map(fromPage?.month === shown ? fromPage.links : links), [fromPage, shown, links])
  return <CalendarBox month={shown} links={days} today={today} />
}
