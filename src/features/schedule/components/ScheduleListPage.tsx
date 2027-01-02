import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { listSongsOf } from '../event-songs.service'
import { KIND_LABEL, asksAttendance, isAwaitingReport, scheduleListPath, schedulePath, splitUpcomingPast } from '../schedule.logic'
import { listSchedules } from '../schedule.service'
import type { ScheduleKind, ScheduleSummary } from '../schedule.types'
import { LiveSongs } from './LiveSongs'
import { ScheduleRow } from './ScheduleRow'

export type ListSearchParams = { past?: string | string[] }

const PAST_LIMIT = 10

/** 練習の一覧・ライブの一覧。ライブには、演奏する曲と担当も出す */
export async function ScheduleListPage({ kind, past: pastParam }: { kind: ScheduleKind } & ListSearchParams) {
  const path = scheduleListPath(kind)
  const user = await requireUser(path)
  const admin = isAdminRole(user.role)
  const now = new Date()
  const label = KIND_LABEL[kind]
  const { upcoming, past } = splitUpcomingPast(await listSchedules(user, { kind }), now)
  const shownPast = pastParam === 'all' ? past : past.slice(0, PAST_LIMIT)
  const songs = kind === 'event' ? await listSongsOf([...upcoming, ...shownPast].map(({ id }) => id)) : null
  const unanswered = upcoming.filter((item) => item.myStatus === null && asksAttendance(item, now)).length

  const list = (items: ScheduleSummary[], isPast: boolean) =>
    items.length === 0 ? (
      <p>なし</p>
    ) : (
      <ul className="line-list">
        {items.map((item) => (
          <ScheduleRow key={item.id} item={item} now={now} answerable={!isPast} showReportLink={admin && isAwaitingReport(item, now)}>
            {songs?.has(item.id) && <LiveSongs songs={songs.get(item.id)!} played={isPast} />}
          </ScheduleRow>
        ))}
      </ul>
    )

  return (
    <>
      <h1 className="page-title">{label}</h1>
      {/* 日程調整は、メンバーならだれでも始められる。登録と曲の投票は管理者だけ */}
      {(admin || kind === 'activity') && (
        <p className="button-row page-actions">
          {kind === 'activity' && (
            <Link href="/polls/new" className="btn">
              日程調整から決める
            </Link>
          )}
          {admin && (
            <Link href={schedulePath(kind, 'new')} className="btn">
              {label}を登録する
            </Link>
          )}
          {admin && kind === 'event' && (
            <Link href="/songs/new" className="btn">
              曲の投票を作る
            </Link>
          )}
        </p>
      )}
      <p className="meta">
        <Link href="/profile#calendar">スマホのカレンダーに入れる »</Link>
      </p>

      <h2 className="section-title">これからの{label}</h2>
      {unanswered > 0 && (
        <p className="note">
          出欠が未回答の{label}が <strong>{unanswered}件</strong> あります。
        </p>
      )}
      {list(upcoming, false)}

      <h2 className="section-title">終わった{label}</h2>
      {list(shownPast, true)}
      {shownPast.length < past.length && (
        <p>
          {/* 押した所に、続きが出る（ページの一番上へ戻さない）。#past で見出しへ飛ばすと、予定を開いて戻ったときも見出しまで戻ってしまう */}
          <Link href={`${path}?past=all`} scroll={false}>
            終わった{label}をすべて見る（全 {past.length} 件） »
          </Link>
        </p>
      )}
    </>
  )
}
