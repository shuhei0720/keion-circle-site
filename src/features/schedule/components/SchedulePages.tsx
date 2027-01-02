// 予定のページの中身。練習（/activity-schedules）とライブ（/events）で URL が分かれているので、
// 両方の page.tsx から同じ部品を呼ぶ。
import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { NotFoundError } from '@/lib/errors'
import { requireAdminUser, requireUser } from '@/lib/session'
import { toTimeInput, toWallClockInput } from '@/lib/wallclock'
import { KeepInput } from '@/components/KeepInput'
import { listActiveMembers } from '@/features/members/members.service'
import { guestsStillUnregistered } from '@/features/polls/guests.logic'
import { listScheduleGuests } from '@/features/polls/guests.service'
import { PostForm } from '@/features/posts/components/PostForm'
import { listVideoTitles } from '@/features/posts/post-songs.service'
import { getReportDraft } from '@/features/posts/posts.service'
import { reportTemplate } from '@/features/posts/report-template.logic'
import { youtubeState } from '@/features/youtube/youtube-connection.service'
import { KIND_LABEL, carriedMapUrl, scheduleListPath, schedulePath } from '../schedule.logic'
import { copiedParts, playerNames } from '../event-songs.logic'
import { listRecentPlaces } from '../schedule-choices.service'
import { getSchedule } from '../schedule.service'
import type { ScheduleKind } from '../schedule.types'
import { listScheduleTasks } from '../tasks.service'
import { ScheduleDetailView } from './ScheduleDetailView'
import { ScheduleForm } from './ScheduleForm'

async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise
  } catch (err) {
    if (err instanceof NotFoundError) notFound()
    throw err
  }
}

// 題名（generateMetadata）と本文で同じ予定を読むので、同じリクエストの中では1回だけ問い合わせる
const loadSchedule = cache(getSchedule)

/** 個別ページ */
export async function ScheduleDetailPage({ kind, id }: { kind: ScheduleKind; id: string }) {
  const user = await requireUser(schedulePath(kind, id))
  const [schedule, members, tasks, guests] = await Promise.all([orNotFound(loadSchedule(user, kind, id)), listActiveMembers(), listScheduleTasks(user, { kind, id }), listScheduleGuests({ kind, id })])
  return <ScheduleDetailView schedule={schedule} viewer={user} members={members} tasks={tasks} guests={guestsStillUnregistered(guests, members, schedule.attendees)} />
}

/** 個別ページの題名（ブラウザのタブに出る） */
export async function scheduleTitle(kind: ScheduleKind, id: string): Promise<string> {
  const user = await requireUser(schedulePath(kind, id))
  return (await orNotFound(loadSchedule(user, kind, id))).title
}

/** 登録・編集の欄で選べるもの（前に使った場所と、メンバーの名前） */
async function formChoices() {
  const [places, members] = await Promise.all([listRecentPlaces(), listActiveMembers()])
  return { places, members: playerNames(members) }
}

/**
 * 登録ページ
 * @param from もとにする予定の ID。題名・場所・内容・課題曲を引き継ぐ。日時は空のまま（前の日時を入れると、直し忘れたまま全員にメールが届く）
 */
export async function ScheduleNewPage({ kind, from }: { kind: ScheduleKind; from?: string | string[] }) {
  const baseId = typeof from === 'string' && from ? from : null
  const user = await requireAdminUser(`${schedulePath(kind, 'new')}${baseId ? `?from=${encodeURIComponent(baseId)}` : ''}`)
  const [base, choices] = await Promise.all([baseId ? orNotFound(getSchedule(user, kind, baseId)) : null, formChoices()])
  return (
    <>
      <h1 className="page-title">{KIND_LABEL[kind]}を登録する</h1>
      {base && <p className="note">「{base.title}」の内容を入力済みです。日時を入れてください。</p>}
      {/* もとにした予定が変わったら、欄を作り直す（同じ画面のまま、横のメニューから空の登録へ移れる） */}
      <KeepInput key={baseId} name="schedule" userId={user.id} notice="new">
        <ScheduleForm
          {...choices}
          cancelHref={base ? schedulePath(kind, base.id) : scheduleListPath(kind)}
          defaults={{ id: null, version: null, kind, title: base?.title ?? '', date: '', endTime: '', afterParty: null, location: base?.location ?? '', locationUrl: base ? carriedMapUrl(base) : '', content: base?.content ?? '', songs: (base?.songs ?? []).map((song) => ({ ...song, parts: copiedParts(song.parts) })) }}
        />
      </KeepInput>
    </>
  )
}

/** 編集ページ */
export async function ScheduleEditPage({ kind, id }: { kind: ScheduleKind; id: string }) {
  const path = schedulePath(kind, id)
  const user = await requireAdminUser(`${path}/edit`)
  const [schedule, choices, videoTitles] = await Promise.all([orNotFound(getSchedule(user, kind, id)), formChoices(), kind === 'event' ? listVideoTitles(id) : []])
  return (
    <>
      <h1 className="page-title">{KIND_LABEL[kind]}の予定を編集する</h1>
      <KeepInput name="schedule" userId={user.id} notice="edit">
        <ScheduleForm
          {...choices}
          videoTitles={videoTitles}
          cancelHref={path}
          defaults={{
            id: schedule.id,
            version: schedule.version,
            kind,
            title: schedule.title,
            date: schedule.date ? toWallClockInput(schedule.date) : '',
            endTime: toTimeInput(schedule.endsAt),
            afterParty: schedule.afterParty,
            location: schedule.location ?? '',
            locationUrl: schedule.locationUrl ?? '',
            content: schedule.content ?? '',
            songs: schedule.songs,
          }}
        />
      </KeepInput>
    </>
  )
}

/** 活動報告を書くページ。予定の日時・場所と出欠から、下書きを組み立てて出す */
export async function ScheduleReportPage({ kind, id }: { kind: ScheduleKind; id: string }) {
  const path = schedulePath(kind, id)
  const user = await requireAdminUser(`${path}/report`)
  const [draft, members, youtube] = await Promise.all([orNotFound(getReportDraft(user, kind, id)), listActiveMembers(), youtubeState()])
  // すでに報告がある予定では、2つ目を書かせない（古いリンクや「戻る」で開いた場合）
  if (draft.existingPostPath) redirect(draft.existingPostPath)
  const parts = { ...draft.parts, songs: draft.parts.songs.length > 0 ? draft.parts.songs : draft.nextSongs }
  const filled = [parts.date && '日時', parts.place && '場所', parts.people.length > 0 && '参加した人', parts.songs.length > 0 && '曲'].filter(Boolean)
  return (
    <>
      <h1 className="page-title">活動報告を書く</h1>
      {filled.length > 0 && (
        <p className="note">
          {filled.join('・')}は入力済みです。違うところは直してください。
          {draft.nextSongs.length > 0 && '曲は次のライブの課題曲です。合わせていない曲は消してください。'}
        </p>
      )}
      <PostForm
        userId={user.id}
        members={members}
        youtube={youtube}
        cancelHref={path}
        defaults={{ id: null, version: null, title: draft.title, content: reportTemplate(parts), youtubeUrls: [], images: [], videos: [], participantIds: draft.participantIds, status: null, source: draft.source }}
      />
    </>
  )
}
