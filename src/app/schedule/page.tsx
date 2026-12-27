import type { Metadata } from 'next'
import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { isPastDay, monthKey } from '@/lib/wallclock'
import { ScheduleRow } from '@/features/schedule/components/ScheduleRow'
import { isAwaitingReport, splitUpcomingPast } from '@/features/schedule/schedule.logic'
import { listSchedules } from '@/features/schedule/schedule.service'
import { isMonthKey, shiftMonth } from '@/features/shell/shell.logic'

export const metadata: Metadata = { title: '予定' }

type Props = { searchParams: Promise<{ month?: string; past?: string }> }

const PAST_LIMIT = 10

export default async function SchedulePage({ searchParams }: Props) {
  const params = await searchParams
  const user = await requireUser('/schedule')
  const admin = isAdminRole(user.role)
  const now = new Date()
  const all = await listSchedules(user)
  const month = isMonthKey(params.month) ? params.month : null

  // 日程調整は、メンバーならだれでも始められる。予定を直接登録できるのは管理者だけ
  const actionLinks = (
    <p className="button-row page-actions">
      <Link href="/polls/new" className="btn">
        日程調整から決める
      </Link>
      {admin && (
        <>
          <Link href="/activity-schedules/new" className="btn">
            活動の予定を登録する
          </Link>
          <Link href="/events/new" className="btn">
            イベントを登録する
          </Link>
        </>
      )}
    </p>
  )

  if (month) {
    const [year, m] = month.split('-').map(Number)
    const items = all.filter((s) => s.date && monthKey(s.date) === month).sort((a, b) => a.date!.getTime() - b.date!.getTime())
    return (
      <>
        <h1 className="page-title">
          {year}年{m}月の予定
        </h1>
        {actionLinks}
        <p className="meta" style={{ marginBottom: 12 }}>
          <Link href={`/schedule?month=${shiftMonth(month, -1)}`}>« 前の月</Link>
          <span className="sep">|</span>
          <Link href="/schedule">これからの予定</Link>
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
      </>
    )
  }

  const { upcoming, past } = splitUpcomingPast(all, now)
  // 今日の予定でも、始まる時刻を過ぎていれば報告を書ける
  const awaiting = admin ? all.filter((item) => isAwaitingReport(item, now)).sort((a, b) => b.date!.getTime() - a.date!.getTime()) : []
  const showAllPast = params.past === 'all'
  const shownPast = showAllPast ? past : past.slice(0, PAST_LIMIT)
  const unanswered = upcoming.filter((item) => item.myStatus === null).length

  return (
    <>
      <h1 className="page-title">予定</h1>
      {actionLinks}
      <p className="meta">
        <Link href="/profile#calendar">スマホのカレンダーに入れる »</Link>
      </p>

      <h2 className="section-title">これからの予定</h2>
      {unanswered > 0 && (
        <p className="note">
          出欠が未回答の予定が <strong>{unanswered}件</strong> あります。
        </p>
      )}
      {upcoming.length === 0 ? (
        <p>なし</p>
      ) : (
        <ul className="line-list">
          {upcoming.map((item) => (
            <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable />
          ))}
        </ul>
      )}

      {awaiting.length > 0 && (
        <>
          <h2 className="section-title">活動報告がまだの予定</h2>
          <p className="meta">日時・場所・参加した人は入力済みです。写真を足して公開してください。</p>
          <ul className="line-list">
            {awaiting.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable={false} showReportLink />
            ))}
          </ul>
        </>
      )}

      <h2 className="section-title">終わった予定</h2>
      {past.length === 0 ? (
        <p>なし</p>
      ) : (
        <>
          <ul className="line-list">
            {shownPast.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable={false} />
            ))}
          </ul>
          {!showAllPast && past.length > PAST_LIMIT && (
            <p>
              <Link href="/schedule?past=all">終わった予定をすべて見る（全 {past.length} 件） »</Link>
            </p>
          )}
        </>
      )}
    </>
  )
}
