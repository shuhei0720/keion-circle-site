import Link from 'next/link'
import { formatWallClock } from '@/lib/wallclock'
import { answerAttendanceAction } from '../schedule.actions'
import { KIND_LABEL, STATUS_MARK, schedulePath } from '../schedule.logic'
import type { ScheduleSummary } from '../schedule.types'
import { AttendanceButtons } from './AttendanceButtons'

type Props = {
  item: ScheduleSummary
  /** 出欠の回答ボタンを出すか（終わった予定では出さない） */
  answerable: boolean
  /** 管理者向けの「報告を書く」を出すか */
  showReportLink?: boolean
}

/** 予定の一覧の1件 */
export function ScheduleRow({ item, answerable, showReportLink = false }: Props) {
  const href = schedulePath(item.kind, item.id)
  return (
    <li>
      <div>
        <strong>{item.date ? formatWallClock(item.date, 'short') : '日時未定'}</strong> <span className="tag">{KIND_LABEL[item.kind]}</span> <Link href={href}>{item.title}</Link>
      </div>
      <div className="meta">
        {item.location && (
          <>
            場所: {item.locationUrl ? <a href={item.locationUrl} target="_blank" rel="noopener noreferrer">{item.location}</a> : item.location}
            <span className="sep">|</span>
          </>
        )}
        {STATUS_MARK.yes} {item.counts.yes}　{STATUS_MARK.maybe} {item.counts.maybe}　{STATUS_MARK.no} {item.counts.no}
        {item.commentCount > 0 && (
          <>
            <span className="sep">|</span>
            <Link href={`${href}#comments`}>コメント ({item.commentCount})</Link>
          </>
        )}
        {item.reportPostId && (
          <>
            <span className="sep">|</span>
            <Link href={`/posts/${item.reportPostId}`}>活動報告を読む</Link>
          </>
        )}
        {showReportLink && !item.reportPostId && (
          <>
            <span className="sep">|</span>
            <Link href={item.draftPostId ? `/posts/${item.draftPostId}/edit` : `${href}/report`}>{item.draftPostId ? '報告の下書きを仕上げる' : '報告を書く'}</Link>
          </>
        )}
      </div>
      {answerable && (
        <div style={{ marginTop: 6 }}>
          <AttendanceButtons action={answerAttendanceAction.bind(null, item.kind, item.id)} current={item.myStatus} label={item.title} />
          {item.myStatus === null && <span className="meta">　← まだ答えていません</span>}
        </div>
      )}
    </li>
  )
}
