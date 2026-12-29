import type { Metadata } from 'next'
import { requireAdminUser } from '@/lib/session'
import { listActiveMembers } from '@/features/members/members.service'
import { PostForm } from '@/features/posts/components/PostForm'
import { ScheduleChoices } from '@/features/schedule/components/ScheduleChoices'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { EMPTY_REPORT, reportTemplate } from '@/features/posts/report-template.logic'
import { listAwaitingReports } from '@/features/schedule/schedule-choices.service'
import { youtubeState } from '@/features/youtube/youtube-connection.service'

export const metadata: Metadata = { title: '活動報告を書く' }

export default async function NewPostPage() {
  const user = await requireAdminUser('/posts/new')
  const [members, youtube, awaiting] = await Promise.all([listActiveMembers(), youtubeState(), listAwaitingReports(user, new Date())])
  return (
    <>
      <h1 className="page-title">活動報告を書く</h1>
      <ScheduleChoices label="予定から書く" items={awaiting} hrefOf={(item) => `${schedulePath(item.kind, item.id)}/report`} />
      <PostForm
        userId={user.id}
        members={members}
        youtube={youtube}
        cancelHref="/posts"
        defaults={{ id: null, version: null, title: '', content: reportTemplate(EMPTY_REPORT), youtubeUrls: [], images: [], videos: [], participantIds: [], status: null, source: null }}
      />
    </>
  )
}
