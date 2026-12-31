import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { NotFoundError } from '@/lib/errors'
import { requireUser } from '@/lib/session'
import { formatWallClock } from '@/lib/wallclock'
import { PhotoGrid } from '@/features/media/components/PhotoGrid'
import { InstrumentMarks } from '@/features/members/components/InstrumentMarks'
import { getMemberProfile } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { SongVideo } from '@/features/posts/components/SongVideo'
import { listPerformances } from '@/features/posts/post-songs.service'
import type { Performance } from '@/features/posts/post-songs.types'
import { schedulePath } from '@/features/schedule/schedule.logic'

type Props = { params: Promise<{ id: string }> }

/** ライブごとに出す写真の数。続きは活動報告で見る */
const PHOTOS = 6

const loadPerson = cache(async (id: string) => {
  const user = await requireUser(`/users/${id}/songs`)
  try {
    const profile = await getMemberProfile(id)
    return { profile, isSelf: user.id === id, title: user.id === id ? '自分の演奏' : `${displayName(profile)} さんの演奏` }
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    throw err
  }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await loadPerson((await params).id)).title }
}

function PerformanceSection({ performance: { event, videos, others, report } }: { performance: Performance }) {
  return (
    <section>
      <h2 className="section-title">
        {formatWallClock(event.date, 'date')} <Link href={schedulePath('event', event.id)}>{event.title}</Link>
      </h2>
      {videos.map(({ video, songs, post }) => (
        <div key={`${post.id} ${video.url}`}>
          {/* ライブの前の練習など、別の報告の動画。どの報告かは、動画の上に出す（下に出すと、次の動画の見出しに見える） */}
          {post.id !== report?.id && (
            <p className="meta">
              <Link href={`/posts/${post.id}`}>{post.title}</Link>
            </p>
          )}
          <SongVideo video={{ ...video, label: `${post.title} の${video.label}` }} songs={songs} />
        </div>
      ))}
      {others.length > 0 && (
        <ul className="own-songs">
          {others.map(({ title, instruments }) => (
            <li key={title}>
              {title}{' '}
              <small>
                <InstrumentMarks names={instruments} />
              </small>
            </li>
          ))}
        </ul>
      )}
      {report && report.images.length > 0 && <PhotoGrid urls={report.images.slice(0, PHOTOS)} />}
      {report && (
        <p>
          <Link href={`/posts/${report.id}`}>活動報告{report.images.length > PHOTOS && `（写真${report.images.length}枚）`} »</Link>
        </p>
      )}
    </section>
  )
}

export default async function MemberSongsPage({ params }: Props) {
  const { id } = await params
  const { profile, isSelf, title } = await loadPerson(id)
  const performances = await listPerformances(profile.name, new Date())
  return (
    <>
      <h1 className="page-title">{title}</h1>
      {performances.length === 0 && (
        <p>
          なし。
          {isSelf && (
            <>
              ライブのページの課題曲で担当に入ると、ここに曲と動画が出ます。
              <br />
              担当に名字があるのに出ないときは、管理者がライブの編集で担当をフルネームに直すと出ます。
            </>
          )}
        </p>
      )}
      {performances.map((performance) => (
        <PerformanceSection key={performance.event.id} performance={performance} />
      ))}
      <p style={{ marginTop: 20 }}>
        <Link href={`/users/${id}`}>« {isSelf ? '自分のプロフィール' : displayName(profile)}</Link>
      </p>
    </>
  )
}
