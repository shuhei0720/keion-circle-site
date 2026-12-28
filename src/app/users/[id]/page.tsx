import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { NotFoundError } from '@/lib/errors'
import { isAdminRole, roleLabel } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { Avatar } from '@/components/Avatar'
import { RichText } from '@/components/RichText'
import { InstrumentMarks } from '@/features/members/components/InstrumentMarks'
import { getMemberProfile } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { listPostsOfMember } from '@/features/posts/posts.service'

type Props = { params: Promise<{ id: string }> }

const loadProfile = cache(async (id: string) => {
  try {
    return await getMemberProfile(id)
  } catch (err) {
    if (err instanceof NotFoundError) return null
    throw err
  }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  await requireUser(`/users/${id}`)
  const profile = await loadProfile(id)
  return { title: profile ? displayName(profile) : 'メンバー' }
}

type PostRef = { id: string; title: string; createdAt: Date }

function PostList({ posts, total }: { posts: PostRef[]; total: number }) {
  if (total === 0) return <p className="meta">なし</p>
  return (
    <>
      <ul className="line-list">
        {posts.map((post) => (
          <li key={post.id}>
            <span className="meta">{formatInstant(post.createdAt, 'date')}</span>　<Link href={`/posts/${post.id}`}>{post.title || '（題名なし）'}</Link>
          </li>
        ))}
      </ul>
      {total > posts.length && <p className="meta">ほか {total - posts.length}件</p>}
    </>
  )
}

export default async function MemberPage({ params }: Props) {
  const { id } = await params
  const user = await requireUser(`/users/${id}`)
  const profile = await loadProfile(id)
  if (!profile) notFound()
  const posts = await listPostsOfMember(id)
  const name = displayName(profile)
  return (
    <>
      <h1 className="page-title">{name}</h1>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <Avatar url={profile.avatarUrl} name={profile.name} size={96} />
        <table className="grid-table" style={{ flex: '1 1 260px' }}>
          <tbody>
            <tr>
              <th scope="row" style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                楽器
              </th>
              <td>
                <InstrumentMarks names={profile.instruments} />
              </td>
            </tr>
            {isAdminRole(profile.role) && (
              <tr>
                <th scope="row" style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                  役割
                </th>
                <td>{roleLabel(profile.role)}</td>
              </tr>
            )}
            <tr>
              <th scope="row" style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                登録
              </th>
              <td>{formatInstant(profile.createdAt, 'date')}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {profile.bio ? (
        <div style={{ marginTop: 12 }}>
          <RichText text={profile.bio} />
        </div>
      ) : (
        <p className="meta" style={{ marginTop: 12 }}>
          自己紹介は未記入です。
        </p>
      )}

      {profile.id === user.id && (
        <p>
          <Link href="/profile">プロフィールを編集する »</Link>
        </p>
      )}

      <p>
        <Link href={`/users/${profile.id}/songs`}>{profile.id === user.id ? '自分の演奏' : `${name} さんの演奏`} »</Link>
      </p>

      <h2 className="section-title">参加した活動（{posts.joinedCount}回）</h2>
      <PostList posts={posts.joined} total={posts.joinedCount} />

      {posts.writtenCount > 0 && (
        <>
          <h2 className="section-title">書いた活動報告（{posts.writtenCount}件）</h2>
          <PostList posts={posts.written} total={posts.writtenCount} />
        </>
      )}

      <p style={{ marginTop: 20 }}>
        <Link href="/users">« メンバーの一覧へ</Link>
      </p>
    </>
  )
}
