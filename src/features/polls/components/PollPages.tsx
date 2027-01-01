// 日程調整の個別・編集・確定ページの中身。
import { cache } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { remindsBeforeDeadline } from '@/lib/reminder-time'
import { requireUser, type Actor } from '@/lib/session'
import { dayKey, formatPeriod, instantToWallClock, isPastDay, startOfDay } from '@/lib/wallclock'
import { ActionForm } from '@/components/ActionForm'
import { CopyButton } from '@/components/CopyButton'
import { KeepInput } from '@/components/KeepInput'
import { SubmitButton } from '@/components/SubmitButton'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { STATUS_MARK } from '@/features/schedule/schedule.logic'
import { listRecentPlaces } from '@/features/schedule/schedule-choices.service'
import { listSchedules } from '@/features/schedule/schedule.service'
import { wantedTime } from '@/features/studios/studios.logic'
import { listUsualStudios } from '@/features/studios/studios.service'
import { busyDays } from '../candidates.logic'
import { answerPath, earlyAnswerNote, ownAnswer } from '../guests.logic'
import { answerPollAction, cancelPollAction, decidePollAction, deletePollAction, reopenPollAction, withdrawAnswerAction } from '../polls.actions'
import { allAnswers, blankOptions, buildPollCopyText, buildReminderText, canManagePoll, defaultChoice, namesToRemind, periodValue, tallyPoll, waitingNames } from '../polls.logic'
import { getPoll, listRecentPeriods } from '../polls.service'
import { AnswerForm } from './AnswerForm'
import { DecideForm } from './DecideForm'
import { PollForm } from './PollForm'
import { GuestForm } from './GuestForm'
import { PollBoard } from './PollBoard'
import { PollHead } from './PollHead'
import { PollTop } from './PollTop'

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

/**
 * 個別ページ（回答と結果）
 * @param edit 入力欄に出す人。登録していない人の回答の ID か、`new`（登録していない人の分を足す）。空なら自分
 */
export async function PollDetailPage({ id, edit }: { id: string; edit: string | undefined }) {
  const user = await requireUser(`/polls/${id}`)
  const [poll, members] = await Promise.all([pollOrNotFound(user, id), listActiveMembers()])
  const now = new Date()
  const path = `/polls/${poll.id}`
  const url = `${siteBaseUrl()}${answerPath(poll.shareKey)}`
  const open = poll.status === 'open'
  const manage = canManagePoll(user, poll)
  const own = ownAnswer(poll, members, user.id)
  /** ログインして答えたか。ログインせずに自分の名前で答えたものは、保存するまで本人の回答にならない */
  const answered = own !== null && own.guest === null
  const guest = poll.guests.find((row) => row.id === edit) ?? null
  const forGuest = guest !== null || edit === 'new'
  /** 直そうとした、登録していない人の回答が、もう無い。自分の欄を出す */
  const gone = Boolean(edit) && !forGuest
  const { unanswered, partly } = waitingNames(poll, members, now)
  // 催促する相手（見ている本人は入れない）。本人しか残っていなければ、催促のボタンは出さない
  const toRemind = namesToRemind(poll, members, now, user.id)
  const blanks = own ? blankOptions(poll.options, own.answers, now).length : 0
  const people = [
    ...poll.responses.map(({ user: member, ...row }) => ({ ...row, key: member.id, name: displayName(member), editHref: member.id === user.id ? `${path}#answer` : null })),
    ...poll.guests.map((row) => ({ ...row, key: row.id, editHref: `${path}?edit=${row.id}#answer` })),
  ]
  const invite = open && (
    <div className="button-row">
      <CopyButton text={buildPollCopyText(poll, url)} className="btn">
        案内文をコピー
      </CopyButton>
    </div>
  )
  // 作った直後は、まずメンバーに知らせる。だれかが答えたら、表の下へ移す
  const fresh = manage && people.length === 0

  return (
    <article className="entry">
      <PollHead poll={poll} now={now} member />

      {fresh && invite}

      {open && (
        <p className="button-row">
          <Link href={`${path}#answer`} className={answered ? 'btn' : 'btn btn-primary'}>
            {answered ? '自分の出欠を変更する' : '出欠を入力する'}
          </Link>
        </p>
      )}
      <PollTop poll={poll} people={people} now={now} decidePath={manage ? `${path}/decide` : null} />

      <section>
        <h2 className="section-title">日程</h2>
        <PollBoard poll={poll} people={people} />
        {manage && open && (
          <div className="button-row">
            <Link href={`${path}/decide`} className="btn">
              日程を決める
            </Link>
          </div>
        )}
      </section>

      {open && (
        <section id="answer">
          <h2 className="section-title">{(forGuest ? guest : answered) ? '出欠を変更する' : '出欠を入力する'}</h2>
          {forGuest ? (
            <GuestForm poll={poll} guest={guest} gone={null} now={now} userId={user.id} path={path} />
          ) : (
            <>
              {blanks > 0 && <p className="note">未回答の候補が{blanks}件あります。</p>}
              {own?.guest && <p className="note">ログインせずに入力された「{own.guest.name}」の回答です。「変更する」を押すと、自分の回答になります。別の人の回答なら、先に表の名前を押して、名前を変えてください。</p>}
              {/* 消された回答を直す URL へ移ったら、欄を作り直す（前に出した「保存しました」を残さない） */}
              <KeepInput key={gone ? `gone:${edit}` : 'own'} name="answer" userId={user.id} notice="unsent">
                <AnswerForm
                  action={answerPollAction.bind(null, poll.id)}
                  options={poll.options}
                  memberName={displayName(user)}
                  current={own}
                  savedNote={answered ? '回答を保存しました。' : null}
                  gone={gone}
                />
              </KeepInput>
              {answered && (
                <ActionForm action={withdrawAnswerAction.bind(null, poll.id)} style={{ marginTop: 6 }}>
                  <SubmitButton className="linklike danger" confirm={{ text: '回答を取り消しますか？', yes: '取り消す', no: '取り消さない' }}>
                    回答を取り消す
                  </SubmitButton>
                </ActionForm>
              )}
            </>
          )}
          <p className="meta" style={{ marginTop: 16 }}>
            {forGuest ? <Link href={`${path}#answer`}>自分の出欠を入力する »</Link> : <Link href={`${path}?edit=new#answer`}>登録していない人の分を入力する »</Link>}
          </p>
        </section>
      )}

      {open && (
        <section>
          <h2 className="section-title">未回答</h2>
          <p>
            <strong>未回答（{unanswered.length}名）</strong>: {unanswered.join('、') || 'なし'}
            {partly.length > 0 && (
              <>
                <br />
                <strong>一部未回答（{partly.length}名）</strong>: {partly.join('、')}
              </>
            )}
          </p>
          {unanswered.length + partly.length > 0 && (
            <>
              {toRemind.length > 0 && (
                <div className="button-row">
                  <CopyButton text={buildReminderText(poll, toRemind, url)} className="btn">
                    催促の文面をコピー
                  </CopyButton>
                </div>
              )}
              {remindsBeforeDeadline(poll.deadline, now) && <p className="meta">未回答の人には、締切の前日の18時台にメールが届きます（お知らせメールを止めている人を除く）。</p>}
            </>
          )}
        </section>
      )}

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
                <SubmitButton className="linklike" confirm={{ text: 'この日程調整を中止しますか？（あとで再開できます）', yes: '中止する', no: '中止しない' }}>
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
          {/* 決めたあとに予定を削除したら、決め直せるようにする */}
          {poll.status === 'decided' && poll.scheduleDeleted && (
            <>
              <ActionForm action={reopenPollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
                <SubmitButton className="linklike" confirm={{ text: '受付中に戻しますか？\n回答はそのまま残り、日程を決め直せます。', yes: '受付中に戻す' }}>
                  受付中に戻す
                </SubmitButton>
              </ActionForm>
              <span className="sep">|</span>
            </>
          )}
          <ActionForm action={deletePollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
            <SubmitButton className="linklike danger" confirm={{ text: 'この日程調整を削除しますか？\n回答も消えます。作成済みの予定は残ります。', yes: '削除する' }}>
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

/** 候補を選ぶ欄に出す、今日の日付・予定のある日・最近使った時間 */
async function pickerDays(user: Actor) {
  const today = startOfDay(instantToWallClock(new Date()))
  const [schedules, recent] = await Promise.all([listSchedules(user, { from: today }), listRecentPeriods(user)])
  return { today: dayKey(today), busy: busyDays(schedules), recent: recent.map(periodValue) }
}

/** 作成ページ */
export async function PollNewPage() {
  const user = await requireUser('/polls/new')
  return (
    <>
      <h1 className="page-title">日程調整を作る</h1>
      <KeepInput name="poll" userId={user.id} notice="new">
        <PollForm
          cancelHref="/polls"
          picker={{ ...(await pickerDays(user)), answered: [] }}
          places={await listRecentPlaces()}
          defaults={{ id: null, version: null, title: '', description: '', kind: 'activity', location: '', locationUrl: '', afterParty: null, deadline: '', options: [] }}
        />
      </KeepInput>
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
      <KeepInput name="poll" userId={user.id} notice="edit">
        <PollForm
          cancelHref={`/polls/${id}`}
          picker={{
            ...(await pickerDays(user)),
            answered: poll.options.map((o) => ({ value: periodValue(o), count: allAnswers(poll).filter((r) => r.answers[o.id]).length })),
          }}
          places={await listRecentPlaces()}
          defaults={{
            id: poll.id,
            version: poll.version,
            title: poll.title,
            description: poll.description ?? '',
            kind: poll.kind,
            location: poll.location ?? '',
            locationUrl: poll.locationUrl ?? '',
            afterParty: poll.afterParty,
            deadline: poll.deadline ? dayKey(poll.deadline) : '',
            options: poll.options.map(periodValue),
          }}
        />
      </KeepInput>
    </>
  )
}

/**
 * 確定ページ。選んだ候補で予定を作る前の確認
 * @param option はじめに選んでおく候補。無ければ、これからの候補のうち、○ がいちばん多いもの（defaultChoice）
 */
export async function PollDecidePage({ id, option }: { id: string; option: string | undefined }) {
  const user = await requireUser(`/polls/${id}`)
  const poll = await pollOrNotFound(user, id)
  if (!canManagePoll(user, poll) || poll.status !== 'open') redirect(`/polls/${id}`)
  const now = new Date()
  const tallies = tallyPoll(poll.options, allAnswers(poll))
  // 開いている間に候補から外れた日なら、どれも選ばない。別の日が選ばれていると、気づかずに決めてしまう
  const chosen = option ? tallies.find((t) => t.option.id === option) : defaultChoice(tallies, now)
  const early = earlyAnswerNote(await listActiveMembers(), poll)
  return (
    <>
      <h1 className="page-title">日程を決める</h1>
      <p className="note">
        予定を作成し、選んだ日時への回答を出欠として登録します。メンバーにお知らせメールが届きます。
        {early && (
          <>
            <br />
            {early}
          </>
        )}
      </p>
      {option && !chosen && <p className="note">選んだ日時は、候補から外れています。選び直してください。</p>}
      {!option && !chosen && <p className="note">候補の日時が、どれも過ぎています。下から選ぶか、編集で候補を足してください。</p>}
      <KeepInput name="decide" userId={user.id} notice="edit">
        <DecideForm
          action={decidePollAction.bind(null, poll.id)}
          pollId={poll.id}
          version={poll.version}
          defaultOptionId={chosen?.option.id ?? null}
          defaultKind={poll.kind}
          defaultTitle={poll.title}
          defaultLocation={poll.location ?? ''}
          defaultLocationUrl={poll.locationUrl ?? ''}
          defaultAfterParty={poll.afterParty}
          places={await listRecentPlaces()}
          studios={await listUsualStudios()}
          options={tallies.map((t) => ({
            id: t.option.id,
            period: formatPeriod(t.option.startsAt, t.option.endsAt, 'short'),
            isPast: isPastDay(t.option.startsAt, now),
            wanted: wantedTime(t.option.startsAt, t.option.endsAt),
            counts: `${STATUS_MARK.yes}${t.counts.yes} ${STATUS_MARK.maybe}${t.counts.maybe} ${STATUS_MARK.no}${t.counts.no}${t.best ? ' 最多' : ''}`,
          }))}
        />
      </KeepInput>
    </>
  )
}
