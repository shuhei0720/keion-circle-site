// 回答用のリンク（/answer/<鍵>）の中身。ログインしていない人が、日程調整を見て答える。
import { cache } from 'react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { getCurrentUser } from '@/lib/session'
import { displayName } from '@/features/members/members.types'
import { answerPath } from '../guests.logic'
import { getPollByKey } from '../guests.service'
import type { PollDetail } from '../polls.types'
import { GuestForm } from './GuestForm'
import { OwnAnswerButton } from './OwnAnswerButton'
import { PollBoard } from './PollBoard'
import { PollHead } from './PollHead'
import { PollTop } from './PollTop'

const loadPoll = cache(async (shareKey: string): Promise<PollDetail> => {
  try {
    return await getPollByKey(shareKey)
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    throw err
  }
})

export const guestPollTitle = async (shareKey: string) => (await loadPoll(shareKey)).title

/** @param edit 直す回答の ID（表の名前を押したとき） */
export async function GuestAnswerPage({ shareKey, edit }: { shareKey: string; edit: string | undefined }) {
  const [poll, user] = await Promise.all([loadPoll(shareKey), getCurrentUser()])
  const memberPath = `/polls/${poll.id}`
  if (user) redirect(memberPath)
  const path = answerPath(poll.shareKey)
  const now = new Date()
  const guest = poll.guests.find((row) => row.id === edit) ?? null
  const people = [
    // key はページのソースに残る。ログインしていない人に、メンバーの ID を渡さない
    ...poll.responses.map(({ user: member, ...row }, index) => ({ ...row, key: `member-${index}`, name: displayName(member), editHref: null })),
    ...poll.guests.map((row) => ({ ...row, key: row.id, editHref: `${path}?edit=${row.id}#answer` })),
  ]
  return (
    <article className="entry">
      <PollHead poll={poll} now={now} member={false} />
      {poll.status === 'open' && (
        <p className="button-row">
          <OwnAnswerButton pollId={poll.id} path={path} guestIds={poll.guests.map(({ id }) => id)} editing={guest !== null} />
        </p>
      )}
      <PollTop poll={poll} people={people} now={now} decidePath={null} />
      <section>
        <h2 className="section-title">日程</h2>
        <PollBoard poll={poll} people={people} />
      </section>
      {poll.status === 'open' && (
        <section id="answer">
          <h2 className="section-title">{guest ? '出欠を変更する' : '出欠を入力する'}</h2>
          <GuestForm poll={poll} guest={guest} gone={edit && !guest ? edit : null} now={now} userId={null} path={path} />
          <p className="meta" style={{ marginTop: 16 }}>
            サイトに登録している人は、<Link href={`/auth/signin?callbackUrl=${encodeURIComponent(memberPath)}`}>ログイン</Link>してから入力してください。
          </p>
        </section>
      )}
    </article>
  )
}
