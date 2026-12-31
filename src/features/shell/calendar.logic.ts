// サイドバーのカレンダーの、日付から行く先を決める純粋関数。
import { dayKey, monthKey } from '@/lib/wallclock'
import { schedulePath } from '@/features/schedule/schedule.logic'
import type { ScheduleSummary } from '@/features/schedule/schedule.types'

/** 予定のある日と、その行き先（`2027-01-11` → `/events/…`） */
export type DayLink = [day: string, href: string]

/** 予定のある日ごとに、押したときの行き先を決める。同じ日に2つ以上あれば、どちらも選べるように、その月の一覧へ送る */
export function calendarLinks(schedules: Pick<ScheduleSummary, 'kind' | 'id' | 'date'>[]): DayLink[] {
  const links = new Map<string, string>()
  for (const { kind, id, date } of schedules) {
    if (!date) continue
    const key = dayKey(date)
    links.set(key, links.has(key) ? `/schedule?month=${monthKey(date)}` : schedulePath(kind, id))
  }
  return [...links]
}
