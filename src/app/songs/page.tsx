import type { Metadata } from 'next'
import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { formatWallClock } from '@/lib/wallclock'
import { listPlayedSongs } from '@/features/schedule/event-songs.service'
import { PlayedSongs } from '@/features/songs/components/PlayedSongs'
import { SONG_POLL_STATUS_LABEL } from '@/features/songs/songs.logic'
import { listSongPolls } from '@/features/songs/songs.service'
import type { SongPollSummary } from '@/features/songs/songs.types'

export const metadata: Metadata = { title: '曲' }

function SongPollRow({ poll }: { poll: SongPollSummary }) {
  const open = poll.status === 'open'
  return (
    <li>
      <p>
        <span className="tag">{SONG_POLL_STATUS_LABEL[poll.status]}</span>
        {open && !poll.votedByViewer && <span className="tag soon">未投票</span>}
      </p>
      <p className="row-title">
        <Link href={`/songs/${poll.id}`} className="row-link">
          {poll.title}
        </Link>
      </p>
      {poll.chosenTitles.length > 0 && <p>{poll.chosenTitles.join('、')}</p>}
      <div className="meta facts">
        <span>候補 {poll.candidateCount}曲</span>
        <span>投票 {poll.voterCount}名</span>
        {open && poll.deadline && <span>締切 {formatWallClock(poll.deadline, 'shortDate')}</span>}
        {poll.event && <span>{poll.event.title}</span>}
      </div>
    </li>
  )
}

export default async function SongsPage() {
  const user = await requireUser('/songs')
  const [polls, played] = await Promise.all([listSongPolls(user), listPlayedSongs(new Date())])
  const open = polls.filter((poll) => poll.status === 'open')
  const decided = polls.filter((poll) => poll.status === 'decided')
  return (
    <>
      <h1 className="page-title">曲</h1>
      <p>演奏する曲の候補を出し、◎○△ で投票します。決まった曲は、ライブの課題曲に入ります。</p>
      {isAdminRole(user.role) && (
        <p className="button-row page-actions">
          <Link href="/songs/new" className="btn btn-primary">
            曲の投票を作る
          </Link>
        </p>
      )}

      <h2 className="section-title">受付中の投票</h2>
      {open.length === 0 ? (
        <p>なし</p>
      ) : (
        <ul className="line-list">
          {open.map((poll) => (
            <SongPollRow key={poll.id} poll={poll} />
          ))}
        </ul>
      )}

      {decided.length > 0 && (
        <>
          <h2 className="section-title">決まった投票</h2>
          <ul className="line-list">
            {decided.map((poll) => (
              <SongPollRow key={poll.id} poll={poll} />
            ))}
          </ul>
        </>
      )}

      <h2 className="section-title">演奏した曲</h2>
      <p>
        <Link href={`/users/${user.id}/songs`}>自分の演奏 »</Link>
      </p>
      {played.length === 0 ? <p>なし</p> : <PlayedSongs songs={played} />}
    </>
  )
}
