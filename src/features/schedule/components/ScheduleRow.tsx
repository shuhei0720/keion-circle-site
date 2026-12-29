import type { ReactNode } from 'react'
import Link from 'next/link'
import { formatPeriod, isPastYear, monthKey } from '@/lib/wallclock'
import { CommentCount } from '@/components/CommentCount'
import { DateTile } from '@/components/DateTile'
import { Mark } from '@/components/Mark'
import { answerAttendanceAction } from '../schedule.actions'
import { KIND_LABEL, STATUS_MARK, schedulePath, soonLabel } from '../schedule.logic'
import { ATTENDANCE_STATUSES, type ScheduleSummary } from '../schedule.types'
import { AttendanceButtons } from './AttendanceButtons'

type Props = {
  item: ScheduleSummary
  /** 現在の本来の時刻 */
  now: Date
  /** 出欠の回答ボタンを出すか（終わった予定では出さない） */
  answerable: boolean
  /** 管理者向けの「報告を書く」を出すか */
  showReportLink?: boolean
  /** 1件の下に続けて出すもの（ライブの曲と担当） */
  children?: ReactNode
}

/** 予定の一覧の1件 */
export function ScheduleRow({ item, now, answerable, showReportLink = false, children }: Props) {
  const href = schedulePath(item.kind, item.id)
  const soon = item.date && soonLabel(item.date, now)
  return (
    <li className="schedule-row">
      <DateTile date={item.date} />
      <div className="schedule-info">
        <p className="meta">
          {/* 去年までの予定は、今年の予定と見分けられるように、年も出す */}
          {item.date && isPastYear(item.date, now) && <strong> {monthKey(item.date).slice(0, 4)}年</strong>}
          {item.date && <strong> {formatPeriod(item.date, item.endsAt, 'time')}</strong>} <span className="tag">{KIND_LABEL[item.kind]}</span>
          {soon && <span className="tag soon">{soon}</span>}
        </p>
        <p className="row-title">
          <Link href={href}>{item.title}</Link>
        </p>
        <div className="meta facts">
          {item.location && (
            <span>
              <Mark emoji="📍" label="場所" />{' '}
              {item.locationUrl ? (
                <a href={item.locationUrl} target="_blank" rel="noopener noreferrer">
                  {item.location}
                </a>
              ) : (
                item.location
              )}
            </span>
          )}
          <span className="nowrap">
            {ATTENDANCE_STATUSES.map((status) => (
              <span key={status} className={item.counts[status] > 0 ? `count ${status}` : 'count'}>
                {STATUS_MARK[status]} {item.counts[status]}
              </span>
            ))}
          </span>
          {item.commentCount > 0 && <CommentCount href={href} count={item.commentCount} />}
          {item.reportPostId && <Link href={`/posts/${item.reportPostId}`}>活動報告を読む</Link>}
          {showReportLink && !item.reportPostId && (
            <Link href={item.draftPostId ? `/posts/${item.draftPostId}/edit` : `${href}/report`}>{item.draftPostId ? '下書きを編集' : '報告を書く'}</Link>
          )}
        </div>
        {answerable && (
          <div style={{ marginTop: 10 }}>
            <AttendanceButtons action={answerAttendanceAction.bind(null, item.kind, item.id)} current={item.myStatus} label={item.title} />
          </div>
        )}
      </div>
      {/* 日付の下に出る。右の欄に置くと、スマホでは折り返して1行使い、答えて消えたときに下の行がせり上がって、押す場所がずれる */}
      {answerable && item.myStatus === null && <span className="tag unanswered">未回答</span>}
      {children}
    </li>
  )
}
