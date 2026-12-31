// 曲の投票の個別・作成・編集・決定ページの中身。
import { cache } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { remindsBeforeDeadline } from '@/lib/reminder-time'
import { isAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { dayKey, formatInstant, formatWallClock } from '@/lib/wallclock'
import { ActionForm } from '@/components/ActionForm'
import { RichText } from '@/components/RichText'
import { CopyButton } from '@/components/CopyButton'
import { KeepInput } from '@/components/KeepInput'
import { SubmitButton } from '@/components/SubmitButton'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { playerNames } from '@/features/schedule/event-songs.logic'
import { listUpcomingEvents } from '@/features/schedule/event-songs.service'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { addCandidateAction, addSongPartAction, decideSongPollAction, deleteSongPollAction, pasteCandidatesAction, reopenSongPollAction, updateCandidateAction, voteSongsAction } from '../songs.actions'
import { SONG_POLL_STATUS_LABEL, VOTE_FORM_ID, VOTE_RULE, buildSongPollText, buildSongReminderText, notVoted, rankCandidates, songLabel, votersToRemind } from '../songs.logic'
import { getCarryOver, getSongPoll } from '../songs.service'
import type { EventRef } from '../songs.types'
import { CandidateForm } from './CandidateForm'
import type { EventChoice } from './EventSelect'
import { PasteSongsForm } from './PasteSongsForm'
import { SongDecideForm } from './SongDecideForm'
import { SongPollForm } from './SongPollForm'
import { SongVoting } from './SongVoting'

const loadSongPoll = cache(getSongPoll)

async function songPollOrNotFound(...args: Parameters<typeof getSongPoll>) {
  try {
    return await loadSongPoll(...args)
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    throw err
  }
}

export async function songPollTitle(id: string): Promise<string> {
  const user = await requireUser(`/songs/${id}`)
  return (await songPollOrNotFound(user, id)).title
}

const eventLabel = (event: EventRef) => `${event.date ? formatWallClock(event.date, 'shortDate') : '日時未定'} ${event.title}`

/** 選べるライブ。いま選んであるものは、終わっていても残す */
async function eventChoices(current: EventRef | null): Promise<EventChoice[]> {
  const upcoming: EventRef[] = await listUpcomingEvents(new Date())
  const events = current && !upcoming.some((event) => event.id === current.id) ? [current, ...upcoming] : upcoming
  return events.map((event) => ({ id: event.id, title: event.title, label: eventLabel(event) }))
}

/** 個別ページ（候補と投票） */
export async function SongPollDetailPage({ id }: { id: string }) {
  const user = await requireUser(`/songs/${id}`)
  const [poll, members] = await Promise.all([songPollOrNotFound(user, id), listActiveMembers()])
  const manage = isAdminRole(user.role)
  const open = poll.status === 'open'
  const songs = rankCandidates(poll.candidates)
  const chosen = songs.filter((song) => song.candidate.chosen)
  const voted = poll.candidates.some((candidate) => candidate.votes.length > 0)
  const waiting = notVoted(members, poll.candidates).map((member) => displayName(member))
  const toRemind = votersToRemind(members, poll.candidates, user.id)
  const url = `${siteBaseUrl()}/songs/${poll.id}`
  return (
    <article className="entry">
      <p className="entry-date">
        <span className="tag">曲の投票</span> {SONG_POLL_STATUS_LABEL[poll.status]}
        <span className="sep">|</span>
        {displayName(poll.createdBy)} が {formatInstant(poll.createdAt, 'shortDate')} に作成
      </p>
      <h1 className="entry-title">{poll.title}</h1>

      {!open && (
        <div className="note">
          <strong>{chosen.length}曲に決定</strong>
          <ol className="chosen-songs">
            {chosen.map(({ candidate }) => (
              <li key={candidate.id}>{songLabel(candidate)}</li>
            ))}
          </ol>
          {poll.event && <Link href={schedulePath('event', poll.event.id)}>{poll.event.title} の課題曲を見る »</Link>}
        </div>
      )}

      <div className="entry-body">
        <RichText text={poll.description} />
        {(poll.event || poll.deadline) && (
          <p className="meta facts">
            {poll.event && (
              <span>
                ライブ: <Link href={schedulePath('event', poll.event.id)}>{eventLabel(poll.event)}</Link>
              </span>
            )}
            {poll.deadline && <span>投票の締切: {formatWallClock(poll.deadline, 'shortDate')}</span>}
          </p>
        )}
      </div>

      <section>
        <h2 className="section-title">
          候補{open && 'と投票'}（{songs.length}曲）
        </h2>
        {open && (
          <p>
            1人の持ち票は {VOTE_RULE}。{songs.length > 0 && <a href="#add-song">候補を出す »</a>}
          </p>
        )}
        {songs.length === 0 ? (
          <p>なし</p>
        ) : (
          <KeepInput name="votes" userId={user.id} notice="unsent" formId={VOTE_FORM_ID}>
            <SongVoting
              pollId={poll.id}
              voteAction={voteSongsAction.bind(null, poll.id)}
              partAction={addSongPartAction.bind(null, poll.id)}
              open={open}
              songs={songs}
              addedOrder={poll.candidates.map((candidate) => candidate.id)}
              viewer={{ id: user.id, name: displayName(user), manage }}
              members={playerNames(members)}
            />
          </KeepInput>
        )}
      </section>

      {open && (
        <section id="add-song">
          <h2 className="section-title">候補を出す</h2>
          <KeepInput name="candidate" userId={user.id} notice="new">
            <CandidateForm action={addCandidateAction.bind(null, poll.id)} />
          </KeepInput>
          <KeepInput name="paste" userId={user.id} notice="new">
            <PasteSongsForm action={pasteCandidatesAction.bind(null, poll.id)} />
          </KeepInput>
        </section>
      )}

      {open && (
        <section>
          <h2 className="section-title">メンバーに知らせる</h2>
          {songs.length > 0 && (
            <p>
              <strong>未投票（{waiting.length}名）</strong>: {waiting.join('、') || 'なし'}
            </p>
          )}
          <div className="button-row">
            {voted && toRemind.length > 0 ? (
              <CopyButton text={buildSongReminderText(poll, toRemind, url)} className="btn">
                催促の文面をコピー
              </CopyButton>
            ) : (
              <CopyButton text={buildSongPollText(poll, url)} className="btn">
                案内文をコピー
              </CopyButton>
            )}
          </div>
          {waiting.length > 0 && remindsBeforeDeadline(poll.deadline, new Date()) && <p className="meta">未投票の人には、締切の前日の18時台にメールが届きます（お知らせメールを止めている人を除く）。</p>}
        </section>
      )}

      {manage && (
        <>
          {open && songs.length > 0 && (
            <p className="button-row">
              <Link href={`/songs/${poll.id}/decide`} className="btn btn-primary">
                曲を決める
              </Link>
            </p>
          )}
          <div className="entry-footer">
            {open ? (
              <Link href={`/songs/${poll.id}/edit`}>編集</Link>
            ) : (
              <ActionForm action={reopenSongPollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
                <SubmitButton className="linklike" confirm={{ text: '投票の受付を再開しますか？\nライブに入れた課題曲は、そのまま残ります。', yes: '再開する' }}>
                  受付を再開する
                </SubmitButton>
              </ActionForm>
            )}
            <span className="sep">|</span>
            <ActionForm action={deleteSongPollAction.bind(null, poll.id)} style={{ display: 'inline' }}>
              <SubmitButton className="linklike danger" confirm={{ text: 'この曲の投票を削除しますか？\n候補と票も消えます。ライブに入れた課題曲は残ります。', yes: '削除する' }}>
                この投票を削除
              </SubmitButton>
            </ActionForm>
          </div>
        </>
      )}

      <p style={{ marginTop: 24 }}>
        <Link href="/songs">« 曲の一覧へ</Link>
      </p>
    </article>
  )
}

/** 作成ページ */
export async function SongPollNewPage() {
  const user = await requireUser('/songs/new')
  if (!isAdminRole(user.role)) redirect('/songs')
  const [events, carryOver] = await Promise.all([eventChoices(null), getCarryOver(user)])
  return (
    <>
      <h1 className="page-title">曲の投票を作る</h1>
      <KeepInput name="song-poll" userId={user.id} notice="new">
        <SongPollForm
          cancelHref="/songs"
          events={events}
          carryOver={carryOver && { title: carryOver.title, count: carryOver.candidates.length }}
          defaults={{ editing: null, title: '', description: '', deadline: '', eventId: '' }}
        />
      </KeepInput>
    </>
  )
}

/** 編集・決定のページで使う。管理者でなければ、または受付中でなければ、個別ページへ戻す */
async function openPollForAdmin(id: string, page: string) {
  const user = await requireUser(`/songs/${id}/${page}`)
  const poll = await songPollOrNotFound(user, id)
  if (!isAdminRole(user.role) || poll.status !== 'open') redirect(`/songs/${id}`)
  return { poll, userId: user.id }
}

/** 編集ページ */
export async function SongPollEditPage({ id }: { id: string }) {
  const { poll, userId } = await openPollForAdmin(id, 'edit')
  return (
    <>
      <h1 className="page-title">曲の投票を編集する</h1>
      <KeepInput name="song-poll" userId={userId} notice="edit">
        <SongPollForm
          cancelHref={`/songs/${id}`}
          events={await eventChoices(poll.event)}
          defaults={{
            editing: { id, version: poll.version },
            title: poll.title,
            description: poll.description ?? '',
            deadline: poll.deadline ? dayKey(poll.deadline) : '',
            eventId: poll.event?.id ?? '',
          }}
        />
      </KeepInput>
    </>
  )
}

/** 決定ページ */
export async function SongPollDecidePage({ id }: { id: string }) {
  const { poll, userId } = await openPollForAdmin(id, 'decide')
  if (poll.candidates.length === 0) redirect(`/songs/${id}`)
  return (
    <>
      <h1 className="page-title">曲を決める</h1>
      <p>{poll.title}</p>
      <KeepInput name="decide" userId={userId} notice="edit">
        <SongDecideForm
          action={decideSongPollAction.bind(null, id)}
          cancelHref={`/songs/${id}`}
          songs={rankCandidates(poll.candidates)}
          events={await eventChoices(poll.event)}
          defaultEventId={poll.event?.id ?? ''}
        />
      </KeepInput>
    </>
  )
}

/** 候補の編集ページ。出した人と管理者だけ */
export async function CandidateEditPage({ id, candidateId }: { id: string; candidateId: string }) {
  const user = await requireUser(`/songs/${id}/candidates/${candidateId}`)
  const poll = await songPollOrNotFound(user, id)
  const candidate = poll.candidates.find((c) => c.id === candidateId)
  if (!candidate) notFound()
  if (poll.status !== 'open' || !(isAdminRole(user.role) || candidate.createdBy?.id === user.id)) redirect(`/songs/${id}`)
  return (
    <>
      <h1 className="page-title">候補を編集する</h1>
      <KeepInput name="candidate" userId={user.id} notice="edit">
        <CandidateForm action={updateCandidateAction.bind(null, id, candidateId)} editing={{ song: candidate, cancelHref: `/songs/${id}` }} />
      </KeepInput>
    </>
  )
}
