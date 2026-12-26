// 日程調整の個別・編集・確定ページの中身。
import { cache } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { lineShareUrl } from '@/lib/in-app-browser'
import { siteBaseUrl } from '@/lib/notifications'
import { requireUser, type Actor } from '@/lib/session'
import { dayKey, formatInstant, formatWallClock, instantToWallClock, startOfDay, toWallClockInput } from '@/lib/wallclock'
import { ActionForm } from '@/components/ActionForm'
import { CopyButton } from '@/components/CopyButton'
import { RichText } from '@/components/RichText'
import { SubmitButton } from '@/components/SubmitButton'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { KIND_LABEL, STATUS_MARK, schedulePath } from '@/features/schedule/schedule.logic'
import { listSchedules } from '@/features/schedule/schedule.service'
import { busyDays } from '../candidates.logic'
import { answerPollAction, cancelPollAction, deletePollAction, reopenPollAction, withdrawAnswerAction } from '../polls.actions'
import {
  POLL_STATUS_LABEL,
  blankOptions,
  buildPollCopyText,
  buildPollLineText,
  buildReminderText,
  canManagePoll,
  isPastDeadline,
  partlyAnswered,
  tallyPoll,
  unansweredMembers,
} from '../polls.logic'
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
  const waiting = unansweredMembers(members, poll.responses).map((m) => displayName(m))
  const partly = partlyAnswered(poll.options, poll.responses, now).map((response) => displayName(response.user))
  const blanks = mine ? blankOptions(poll.options, mine.answers, now).length : 0
  const url = `${siteBaseUrl()}/polls/${poll.id}`
  const decided = poll.options.find((o) => o.id === poll.decidedOptionId)
  const invite = poll.status === 'open' && (
    <div className="share-row">
      <a href={lineShareUrl(buildPollLineText(poll, url))} className="btn send-line">
        LINE で送る
      </a>
      <CopyButton text={buildPollCopyText(poll, url)} className="btn">
        案内文をコピー
      </CopyButton>
    </div>
  )
  // 作った直後は、まずメンバーに知らせる。だれかが答えたら、集計の下へ移す
  const fresh = manage && poll.responses.length === 0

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
          <strong>{decided ? formatWallClock(decided.startsAt, 'full') : ''} に決定</strong>
          {poll.schedule && (
            <>
              {' '}
              <Link href={schedulePath(poll.schedule.kind, poll.schedule.id)}>予定を見る »</Link>
              <br />
              回答は予定の出欠に登録済みです。
            </>
          )}
          {poll.scheduleDeleted && <> 予定は削除されました。</>}
        </p>
      )}
      {poll.status === 'canceled' && <p className="note">中止になりました。</p>}

      <div className="entry-body">
        <RichText text={poll.description} />
        <p className="meta">
          予定の種類: {KIND_LABEL[poll.kind]}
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
              {poll.status === 'open' && isPastDeadline(poll.deadline, now) && '（締切後も回答可）'}
            </>
          )}
        </p>
      </div>

      {fresh && invite}

      {poll.status === 'open' && (
        <section>
          <h2 className="section-title">{mine ? '自分の回答' : '回答する'}</h2>
          {blanks > 0 && <p className="note">未回答の候補が{blanks}件あります。</p>}
          <AnswerForm action={answerPollAction.bind(null, poll.id)} options={poll.options} current={mine?.answers ?? {}} currentComment={mine?.comment ?? ''} answered={Boolean(mine)} />
          {mine && (
            <ActionForm action={withdrawAnswerAction.bind(null, poll.id)} style={{ marginTop: 6 }}>
              <SubmitButton className="linklike danger" confirm="回答を取り消しますか？">
                回答を取り消す
              </SubmitButton>
            </ActionForm>
          )}
        </section>
      )}

      <section>
        <h2 className="section-title">回答の集計</h2>
        <PollResults poll={poll} tallies={tallies} canDecide={manage && poll.status === 'open'} />
        {poll.status === 'open' && (
          <p style={{ marginTop: 12 }}>
            <strong>未回答（{waiting.length}名）</strong>: {waiting.join('、') || 'なし'}
            {partly.length > 0 && (
              <>
                <br />
                <strong>一部未回答（{partly.length}名）</strong>: {partly.join('、')}
              </>
            )}
          </p>
        )}
        {poll.status === 'open' && waiting.length + partly.length > 0 && (
          <div className="share-row">
            <a href={lineShareUrl(buildReminderText(poll, [...waiting, ...partly], url))} className="btn send-line">
              LINE で催促する
            </a>
            <CopyButton text={buildReminderText(poll, [...waiting, ...partly], url)} className="btn">
              催促の文面をコピー
            </CopyButton>
          </div>
        )}
      </section>

      {!fresh && invite && (
        <section>
          <h2 className="section-title">メンバーに知らせる</h2>
          {invite}
        </section>
      )}

      {manage && (
        <div className="entry-footer">
          {poll.status === 'open' && (
            <>
              <Link href={`/polls/${poll.id}/edit`}>編集</Link>
              <span className="sep">|</span>
              <ActionForm action={cancelPollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
                <SubmitButton className="linklike" confirm="この日程調整を中止しますか？（あとで再開できます）">
                  中止する
                </SubmitButton>
              </ActionForm>
              <span className="sep">|</span>
            </>
          )}
          {poll.status === 'canceled' && (
            <>
              <ActionForm action={reopenPollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
                <SubmitButton className="linklike">受付を再開する</SubmitButton>
              </ActionForm>
              <span className="sep">|</span>
            </>
          )}
          <ActionForm action={deletePollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
            <SubmitButton className="linklike danger" confirm={'この日程調整を削除しますか？\n回答も消えます。作成済みの予定は残ります。'}>
              この日程調整を削除
            </SubmitButton>
          </ActionForm>
        </div>
      )}

      <p style={{ marginTop: 24 }}>
        <Link href="/polls">« 日程調整の一覧へ</Link>
      </p>
    </article>
  )
}

/** 候補を選ぶカレンダーに出す、今日の日付と予定のある日 */
async function pickerDays(user: Actor) {
  const today = startOfDay(instantToWallClock(new Date()))
  return { today: dayKey(today), busy: busyDays(await listSchedules(user, { from: today })) }
}

/** 作成ページ */
export async function PollNewPage() {
  const user = await requireUser('/polls/new')
  return (
    <>
      <h1 className="page-title">日程調整を作る</h1>
      <PollForm
        cancelHref="/polls"
        picker={{ ...(await pickerDays(user)), answered: [] }}
        defaults={{ id: null, version: null, title: '', description: '', kind: 'activity', location: '', locationUrl: '', deadline: '', options: [] }}
      />
    </>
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
        picker={{
          ...(await pickerDays(user)),
          answered: poll.options.map((o) => ({ value: toWallClockInput(o.startsAt), count: poll.responses.filter((r) => r.answers[o.id]).length })),
        }}
        defaults={{
          id: poll.id,
          version: poll.version,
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
        予定を作成し、選んだ日時への回答を出欠として登録します。メンバーにお知らせメールが届きます。
      </p>
      <DecideForm
        pollId={poll.id}
        version={poll.version}
        defaultOptionId={chosen.option.id}
        defaultKind={poll.kind}
        defaultTitle={poll.title}
        defaultLocation={poll.location ?? ''}
        options={tallies.map((t) => ({
          id: t.option.id,
          label: `${formatWallClock(t.option.startsAt, 'short')}　${STATUS_MARK.yes}${t.counts.yes} ${STATUS_MARK.maybe}${t.counts.maybe} ${STATUS_MARK.no}${t.counts.no}${t.best ? '　← 最多' : ''}`,
        }))}
      />
    </>
  )
}
