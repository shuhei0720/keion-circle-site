import Link from 'next/link'
import { formatInstant, formatPeriod, formatWallClock } from '@/lib/wallclock'
import { Mark } from '@/components/Mark'
import { RichText } from '@/components/RichText'
import { displayName } from '@/features/members/members.types'
import { afterPartyLabel } from '@/features/schedule/after-party.logic'
import { KIND_LABEL, schedulePath } from '@/features/schedule/schedule.logic'
import { POLL_STATUS_LABEL, allAnswers, isPastDeadline } from '../polls.logic'
import type { PollDetail } from '../polls.types'

type Props = {
  poll: PollDetail
  now: Date
  /** ログインしている人にだけ出すもの（作った人・予定の種類・予定へのリンク）を出すか */
  member: boolean
}

/** 日程調整の題名・状態・説明。決まったあとは、予定のいまの題名・日時・場所が poll に入っている */
export function PollHead({ poll, now, member }: Props) {
  const { decided } = poll
  const details = [
    member && <span className="no-break">予定の種類: {KIND_LABEL[poll.kind]}</span>,
    poll.location && (
      <>
        <Mark emoji="📍" label="場所" /> {poll.locationUrl ? <a href={poll.locationUrl} target="_blank" rel="noopener noreferrer">{poll.location}</a> : poll.location}
      </>
    ),
    poll.afterParty !== null && <span className="no-break">懇親会: {afterPartyLabel(poll.afterParty)}</span>,
    // 決まったあと・中止のあとは、もう要らない
    poll.status === 'open' && poll.deadline && (
      <>
        回答の締切: {formatWallClock(poll.deadline, 'shortDate')}
        {isPastDeadline(poll.deadline, now) && '（締切後も回答可）'}
      </>
    ),
  ].filter(Boolean)
  return (
    <>
      <p className="entry-date">
        <span className="tag">日程調整</span> {POLL_STATUS_LABEL[poll.status]}
        <span className="sep">|</span>
        回答者 {allAnswers(poll).length}名
        {member && (
          <>
            <span className="sep">|</span>
            {displayName(poll.createdBy)} が {formatInstant(poll.createdAt, 'shortDate')} に作成
          </>
        )}
      </p>
      <h1 className="entry-title">{poll.title}</h1>

      {poll.status === 'decided' && (
        <p className="note">
          <strong>{decided ? formatPeriod(decided.startsAt, decided.endsAt) : ''} に決定</strong>
          {member && poll.schedule && (
            <>
              {' '}
              <Link href={schedulePath(poll.schedule.kind, poll.schedule.id)}>予定を見る »</Link>
              <br />
              回答は予定の出欠に登録済みです。
            </>
          )}
          {/* ログインしていない人は予定のページを開けないので、ここでしか分からない */}
          {poll.scheduleDeleted && <> 予定は削除されました。</>}
        </p>
      )}
      {poll.status === 'canceled' && <p className="note">中止になりました。</p>}

      <div className="entry-body">
        <RichText text={poll.description} />
        {details.length > 0 && (
          <p className="meta">
            {details.map((detail, index) => (
              <span key={index}>
                {index > 0 && <span className="sep">|</span>}
                {detail}
              </span>
            ))}
          </p>
        )}
      </div>
    </>
  )
}
