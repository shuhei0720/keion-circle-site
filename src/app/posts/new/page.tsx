import type { Metadata } from 'next'
import { requireAdminUser } from '@/lib/session'
import { listActiveMembers } from '@/features/members/members.service'
import { PostForm } from '@/features/posts/components/PostForm'
import { youtubeState } from '@/features/youtube/youtube-connection.service'

export const metadata: Metadata = { title: '活動報告を書く' }

export default async function NewPostPage() {
  const user = await requireAdminUser('/posts/new')
  const [members, youtube] = await Promise.all([listActiveMembers(), youtubeState()])
  return (
    <>
      <h1 className="page-title">活動報告を書く</h1>
      <PostForm
        userId={user.id}
        members={members}
        youtube={youtube}
        cancelHref="/posts"
        defaults={{ id: null, version: null, title: '', content: '', youtubeUrls: [], images: [], videos: [], participantIds: [], status: null, source: null }}
      />
    </>
  )
}
