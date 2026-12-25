// 日程調整の個別・編集・確定ページの中身。
import { cache } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { requireUser } from '@/lib/session'
import { dayKey, formatInstant, formatWallClock, toWallClockInput } from '@/lib/wallclock'
import { CopyButton } from '@/components/CopyButton'
import { RichText } from '@/components/RichText'
import { SubmitButton } from '@/components/SubmitButton'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { KIND_LABEL, STATUS_MARK, schedulePath } from '@/features/schedule/schedule.logic'
import { answerPollAction, cancelPollAction, deletePollAction, reopenPollAction, withdrawAnswerAction } from '../polls.actions'
import { POLL_STATUS_LABEL, buildPollCopyText, buildReminderText, canManagePoll, isPastDeadline, tallyPoll, unansweredMembers } from '../polls.logic'
import { getPoll } from '../polls.service'
import { AnswerForm } from './AnswerForm'
import { DecideForm } from './DecideForm'
import { PollForm } from './PollForm'
import { PollResults } from './PollResults'

const loadPoll = cache(getPoll)

async function pollOrNotFound(...args: Parameters<typeof getPoll>) {
  try {
    return await loadPoll(...args)
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    throw err
  }
}

export async function pollTitle(id: string): Promise<string> {
  const user = await requireUser(`/polls/${id}`)
  return (await pollOrNotFound(user, id)).title
}

/** 個別ページ（回答と結果） */
export async function PollDetailPage({ id }: { id: string }) {
  const user = await requireUser(`/polls/${id}`)
  const [poll, members] = await Promise.all([pollOrNotFound(user, id), listActiveMembers()])
  const now = new Date()
  const manage = canManagePoll(user, poll)
  const tallies = tallyPoll(poll.options, poll.responses)
  const mine = poll.responses.find((r) => r.user.id === user.id)
  const waiting = unansweredMembers(members, poll.responses)
  const url = `${siteBaseUrl()}/polls/${poll.id}`
  const decided = poll.options.find((o) => o.id === poll.decidedOptionId)

  return (
    <article className="entry">
      <p className="entry-date">
        <span className="tag">日程調整</span> {POLL_STATUS_LABEL[poll.status]}
        <span className="sep">|</span>
        {displayName(poll.createdBy)} が {formatInstant(poll.createdAt, 'shortDate')} に作成
      </p>
      <h1 className="entry-title">{poll.title}</h1>

      {poll.status === 'decided' && (
        <p className="note">
          <strong>{decided ? formatWallClock(decided.startsAt, 'full') : ''} に決まりました。</strong>
          {poll.schedule && (
            <>
              {' '}
              <Link href={schedulePath(poll.schedule.kind, poll.schedule.id)}>予定を見る »</Link>
              <br />
              ここでの回答は、予定の出欠としてそのまま登録してあります。
            </>
          )}
          {poll.scheduleDeleted && <> この日程で作った予定は、そのあと削除されました。</>}
        </p>
      )}
      {poll.status === 'canceled' && <p className="note">この日程調整は中止になりました。</p>}

      <div className="entry-body">
        <RichText text={poll.description} />
        <p className="meta">
          決まったら作る予定: {KIND_LABEL[poll.kind]}
          {poll.location && (
            <>
              <span className="sep">|</span>
              場所: {poll.locationUrl ? <a href={poll.locationUrl} target="_blank" rel="noopener noreferrer">{poll.location}</a> : poll.location}
            </>
          )}
          {poll.deadline && (
            <>
              <span className="sep">|</span>
              回答の締切: {formatWallClock(poll.deadline, 'shortDate')}
              {poll.status === 'open' && isPastDeadline(poll.deadline, now) && '（過ぎています）'}
            </>
          )}
        </p>
      </div>

      {poll.status === 'open' && (
        <section>
          <h2 className="section-title">{mine ? 'あなたの回答（変更できます）' : 'あなたの都合を答える'}</h2>
          <AnswerForm action={answerPollAction.bind(null, poll.id)} options={poll.options} current={mine?.answers ?? {}} currentComment={mine?.comment ?? ''} answered={Boolean(mine)} />
          {mine && (
            <form action={withdrawAnswerAction.bind(null, poll.id)} style={{ marginTop: 6 }}>
              <SubmitButton className="linklike danger" confirm="あなたの回答を取り消しますか？">
                回答を取り消す
              </SubmitButton>
            </form>
          )}
        </section>
      )}

      <section>
        <h2 className="section-title">みんなの回答</h2>
        <PollResults poll={poll} tallies={tallies} canDecide={manage && poll.status === 'open'} />
        {poll.status === 'open' && (
          <p style={{ marginTop: 12 }}>
            <strong>まだ答えていない人（{waiting.length}名）</strong>: {waiting.length === 0 ? '全員が回答しました。' : waiting.map((m) => displayName(m)).join('、')}
          </p>
        )}
      </section>

      {poll.status === 'open' && (
        <div className="button-row" style={{ marginTop: 14 }}>
          <CopyButton text={buildPollCopyText(poll, url)} className="btn">
            LINE 用の案内文をコピー
          </CopyButton>
          {waiting.length > 0 && (
            <CopyButton text={buildReminderText(poll, waiting.map((m) => displayName(m)), url)} className="btn">
              催促の文面をコピー
            </CopyButton>
          )}
        </div>
      )}

      {manage && (
        <div className="entry-footer">
          {poll.status === 'open' && (
            <>
              <Link href={`/polls/${poll.id}/edit`}>編集</Link>
              <span className="sep">|</span>
              <form action={cancelPollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
                <SubmitButton className="linklike" confirm="この日程調整を中止しますか？（あとで再開できます）">
                  中止する
                </SubmitButton>
              </form>
              <span className="sep">|</span>
            </>
          )}
          {poll.status === 'canceled' && (
            <>
              <form action={reopenPollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
                <SubmitButton className="linklike">受付を再開する</SubmitButton>
              </form>
              <span className="sep">|</span>
            </>
          )}
          <form action={deletePollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
            <SubmitButton className="linklike danger" confirm="この日程調整を削除しますか？回答もすべて消えます。（作った予定は消えません）">
              この日程調整を削除
            </SubmitButton>
          </form>
        </div>
      )}

      <p style={{ marginTop: 24 }}>
        <Link href="/polls">« 日程調整の一覧へ</Link>
      </p>
    </article>
  )
}

/** 編集ページ */
export async function PollEditPage({ id }: { id: string }) {
  const user = await requireUser(`/polls/${id}/edit`)
  const poll = await pollOrNotFound(user, id)
  if (!canManagePoll(user, poll) || poll.status !== 'open') redirect(`/polls/${id}`)
  return (
    <>
      <h1 className="page-title">日程調整を編集する</h1>
      <PollForm
        cancelHref={`/polls/${id}`}
        defaults={{
          id: poll.id,
          title: poll.title,
          description: poll.description ?? '',
          kind: poll.kind,
          location: poll.location ?? '',
          locationUrl: poll.locationUrl ?? '',
          deadline: poll.deadline ? dayKey(poll.deadline) : '',
          options: poll.options.map((o) => toWallClockInput(o.startsAt)),
        }}
      />
    </>
  )
}

/** 確定ページ。選んだ候補で予定を作る前の確認 */
export async function PollDecidePage({ id, optionId }: { id: string; optionId: string | undefined }) {
  const user = await requireUser(`/polls/${id}`)
  const poll = await pollOrNotFound(user, id)
  if (!canManagePoll(user, poll) || poll.status !== 'open') redirect(`/polls/${id}`)
  const tallies = tallyPoll(poll.options, poll.responses)
  const chosen = tallies.find((t) => t.option.id === optionId) ?? tallies.find((t) => t.best) ?? tallies[0]
  return (
    <>
      <h1 className="page-title">日程を決める</h1>
      <p className="note">
        決めると、<strong>予定が自動で作られ</strong>、選んだ日時への回答（○ △ ×）が<strong>そのまま出欠として登録</strong>されます。メンバーには「日程が決まりました」のお知らせが届きます。
      </p>
      <DecideForm
        pollId={poll.id}
        defaultOptionId={chosen.option.id}
        defaultKind={poll.kind}
        defaultTitle={poll.title}
        defaultLocation={poll.location ?? ''}
        options={tallies.map((t) => ({
          id: t.option.id,
          label: `${formatWallClock(t.option.startsAt, 'short')}　${STATUS_MARK.yes}${t.counts.yes} ${STATUS_MARK.maybe}${t.counts.maybe} ${STATUS_MARK.no}${t.counts.no}${t.best ? '　← いちばん集まれる' : ''}`,
        }))}
      />
    </>
  )
}
