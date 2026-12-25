import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { requireAdminUser } from '@/lib/session'
import { listVideoInfos } from '@/features/media/media.service'
import { listActiveMembers } from '@/features/members/members.service'
import { PostForm } from '@/features/posts/components/PostForm'
import { getPost } from '@/features/posts/posts.service'

export const metadata: Metadata = { title: '活動報告を編集する' }

type Props = { params: Promise<{ id: string }> }

export default async function EditPostPage({ params }: Props) {
  const { id } = await params
  const user = await requireAdminUser(`/posts/${id}/edit`)
  const post = await getPost(user, id).catch((err) => {
    if (err instanceof NotFoundError) notFound()
    throw err
  })
  const [members, videos] = await Promise.all([listActiveMembers(), listVideoInfos(post.videoUrls)])
  // 退会などで一覧にいない参加者も、チェックを外さない限り残す
  const listed = new Set(members.map((m) => m.id))
  const allMembers = [...members, ...post.participants.filter((p) => !listed.has(p.id))]
  return (
    <>
      <h1 className="page-title">活動報告を編集する</h1>
      <PostForm
        members={allMembers}
        cancelHref={`/posts/${post.id}`}
        defaults={{
          id: post.id,
          version: post.version,
          title: post.title,
          content: post.content,
          youtubeUrls: post.youtubeUrls,
          images: post.images,
          videos: videos.map((v) => ({ url: v.url, posterUrl: v.posterUrl })),
          participantIds: post.participants.map((p) => p.id),
          status: post.status,
          source: post.source,
        }}
      />
    </>
  )
}
