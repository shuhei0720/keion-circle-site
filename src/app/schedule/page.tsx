import type { Metadata } from 'next'
import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { instantToWallClock, isPastDay, monthKey, parseWallClock } from '@/lib/wallclock'
import { ScheduleRow } from '@/features/schedule/components/ScheduleRow'
import { isAwaitingReport } from '@/features/schedule/schedule.logic'
import { listSchedules } from '@/features/schedule/schedule.service'
import { calendarLinks } from '@/features/shell/calendar.logic'
import { CalendarMonthLinks } from '@/features/shell/components/CalendarMonthLinks'
import { isMonthKey, shiftMonth } from '@/features/shell/shell.logic'

export const metadata: Metadata = { title: '月ごとの予定' }

type Props = { searchParams: Promise<{ month?: string }> }

/** 1か月分の予定（練習とライブ）。カレンダーから開く */
export default async function MonthPage({ searchParams }: Props) {
  const params = await searchParams
  const now = new Date()
  const month = isMonthKey(params.month) ? params.month : monthKey(instantToWallClock(now))
  // ログインし直しても、開こうとした月を出す
  const user = await requireUser(`/schedule?month=${month}`)
  const admin = isAdminRole(user.role)
  const [year, m] = month.split('-').map(Number)
  const items = (await listSchedules(user, { from: parseWallClock(`${month}-01`)!, before: parseWallClock(`${shiftMonth(month, 1)}-01`)! })).sort((a, b) => a.date!.getTime() - b.date!.getTime())

  return (
    <>
      <h1 className="page-title">
        {year}年{m}月の予定
      </h1>
      <p className="meta" style={{ marginBottom: 12 }}>
        <Link href={`/schedule?month=${shiftMonth(month, -1)}`}>« 前の月</Link>
        <span className="sep">|</span>
        <Link href={`/schedule?month=${shiftMonth(month, 1)}`}>次の月 »</Link>
      </p>
      {items.length === 0 ? (
        <p>なし</p>
      ) : (
        <ul className="line-list">
          {items.map((item) => (
            <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable={!isPastDay(item.date!, now)} showReportLink={admin && isAwaitingReport(item, now)} />
          ))}
        </ul>
      )}
      <p style={{ textAlign: 'right' }}>
        <Link href="/activity-schedules">練習の一覧 »</Link>　<Link href="/events">ライブの一覧 »</Link>
      </p>
      {/* サイドバーのカレンダーにも、この月を出す */}
      <CalendarMonthLinks month={month} links={calendarLinks(items)} />
    </>
  )
}
