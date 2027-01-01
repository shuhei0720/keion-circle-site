import type { Metadata } from 'next'
import Link from 'next/link'
import { requireUser } from '@/lib/session'
import { formatInstant, formatPeriod, formatWallClock } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import { POLL_STATUS_LABEL, isPastDeadline } from '@/features/polls/polls.logic'
import { listPolls } from '@/features/polls/polls.service'
import type { PollSummary } from '@/features/polls/polls.types'
import { schedulePath } from '@/features/schedule/schedule.logic'

export const metadata: Metadata = { title: '日程調整' }

function PollRow({ poll, now }: { poll: PollSummary; now: Date }) {
  return (
    <li>
      <p>
        <span className="tag">{POLL_STATUS_LABEL[poll.status]}</span>
        {poll.status === 'open' && !poll.answeredByViewer && <span className="tag soon">未回答</span>}
      </p>
      <p className="row-title">
        <Link href={`/polls/${poll.id}`} className="row-link">
          {poll.title}
        </Link>
      </p>
      <div className="meta">
        候補 {poll.optionCount}件
        <span className="sep">|</span>
        回答 {poll.responseCount}名
        {poll.status === 'open' && poll.deadline && (
          <>
            <span className="sep">|</span>
            締切 {formatWallClock(poll.deadline, 'shortDate')}
            {isPastDeadline(poll.deadline, now) && '（締切後も回答可）'}
          </>
        )}
        {poll.decided && (
          <>
            <span className="sep">|</span>
            {formatPeriod(poll.decided.startsAt, poll.decided.endsAt, 'short')} に決定
          </>
        )}
        {poll.schedule && (
          <>
            <span className="sep">|</span>
            <Link href={schedulePath(poll.schedule.kind, poll.schedule.id)}>予定を見る</Link>
          </>
        )}
        {poll.scheduleDeleted && (
          <>
            <span className="sep">|</span>
            予定は削除されました
          </>
        )}
        <span className="sep">|</span>
        {displayName(poll.createdBy)}（{formatInstant(poll.createdAt, 'shortDate')}）
      </div>
    </li>
  )
}

export default async function PollsPage() {
  const user = await requireUser('/polls')
  const polls = await listPolls(user)
  const now = new Date()
  const open = polls.filter((p) => p.status === 'open')
  const closed = polls.filter((p) => p.status !== 'open')
  return (
    <>
      <h1 className="page-title">日程調整</h1>
      <p>候補の日時に ○ △ × で回答します。決まった日程は予定に登録されます。</p>
      <p className="button-row page-actions">
        <Link href="/polls/new" className="btn btn-primary">
          日程調整を作る
        </Link>
      </p>

      <h2 className="section-title">回答受付中</h2>
      {open.length === 0 ? (
        <p>なし</p>
      ) : (
        <ul className="line-list">
          {open.map((poll) => (
            <PollRow key={poll.id} poll={poll} now={now} />
          ))}
        </ul>
      )}

      {closed.length > 0 && (
        <>
          <h2 className="section-title">終了</h2>
          <ul className="line-list">
            {closed.map((poll) => (
              <PollRow key={poll.id} poll={poll} now={now} />
            ))}
          </ul>
        </>
      )}
    </>
  )
}
