// 予定（練習・ライブ）のデータベース読み書き。2つのテーブルを同じ形にそろえて返す。
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PERSON_SELECT } from '@/features/members/members.types'
import { scheduleVersion } from './event-songs.logic'
import { countAttendance, parseSongs, toAttendanceStatus } from './schedule.logic'
import type { AttendanceStatus, ScheduleDetail, ScheduleInput, ScheduleKind, SchedulePlan, ScheduleSummary } from './schedule.types'

/** 読み出す予定。kind を渡さなければ、練習とライブの両方 */
type ScheduleFilter = { from?: Date; before?: Date; kind?: ScheduleKind }

const LIST_SELECT = {
  id: true,
  title: true,
  date: true,
  endsAt: true,
  locationUrl: true,
  participants: { select: { userId: true, status: true, createdAt: true } },
  _count: { select: { comments: true } },
} as const

type Reports = Map<string, { published: string | null; draft: string | null }>

/** 予定に紐づく活動報告（公開済みと下書き）を引く */
async function findReports(activityIds: string[], eventIds: string[]): Promise<Reports> {
  const reports: Reports = new Map()
  if (activityIds.length === 0 && eventIds.length === 0) return reports
  const posts = await prisma.post.findMany({
    where: { OR: [{ activityScheduleId: { in: activityIds } }, { eventId: { in: eventIds } }] },
    select: { id: true, status: true, activityScheduleId: true, eventId: true },
    orderBy: { createdAt: 'asc' },
  })
  for (const post of posts) {
    const key = post.activityScheduleId ? `activity:${post.activityScheduleId}` : `event:${post.eventId}`
    const entry = reports.get(key) ?? { published: null, draft: null }
    if (post.status === 'draft') entry.draft ??= post.id
    else entry.published ??= post.id
    reports.set(key, entry)
  }
  return reports
}

type Row = {
  id: string
  title: string
  date: Date | null
  endsAt: Date | null
  location: string | null
  locationUrl: string | null
  participants: { userId: string; status: string; createdAt: Date }[]
  _count: { comments: number }
}

function toSummary(kind: ScheduleKind, row: Row, viewerId: string | null, reports: Reports): ScheduleSummary {
  const mine = viewerId ? row.participants.find((p) => p.userId === viewerId) : undefined
  const report = reports.get(`${kind}:${row.id}`)
  return {
    kind,
    id: row.id,
    title: row.title,
    date: row.date,
    endsAt: row.endsAt,
    location: row.location,
    locationUrl: row.locationUrl,
    counts: countAttendance(row.participants),
    myStatus: mine ? toAttendanceStatus(mine.status) : null,
    myAnsweredAt: mine?.createdAt ?? null,
    commentCount: row._count.comments,
    reportPostId: report?.published ?? null,
    draftPostId: report?.draft ?? null,
  }
}

/** 当てはまる予定を、練習とライブを混ぜて返す（並び順は呼び出し側で決める） */
export async function findSchedules(viewerId: string | null, { from, before, kind }: ScheduleFilter = {}, limit = 300): Promise<ScheduleSummary[]> {
  const where = from || before ? { date: { gte: from, lt: before } } : {}
  const [activities, events] = await Promise.all([
    kind === 'event' ? [] : prisma.activitySchedule.findMany({ where, orderBy: { date: 'desc' }, take: limit, select: { ...LIST_SELECT, location: true } }),
    kind === 'activity' ? [] : prisma.event.findMany({ where, orderBy: { date: 'desc' }, take: limit, select: { ...LIST_SELECT, locationName: true } }),
  ])
  const reports = await findReports(activities.map((a) => a.id), events.map((e) => e.id))
  return [
    ...activities.map((a) => toSummary('activity', a, viewerId, reports)),
    ...events.map((e) => toSummary('event', { ...e, location: e.locationName }, viewerId, reports)),
  ]
}

/** 最近使った場所。新しく登録した順 */
export async function findUsedPlaces(limit = 60): Promise<{ location: string | null; locationUrl: string | null }[]> {
  const orderBy = { createdAt: 'desc' } as const
  const activities = await prisma.activitySchedule.findMany({ where: { location: { not: null } }, orderBy, take: limit, select: { location: true, locationUrl: true, createdAt: true } })
  const events = await prisma.event.findMany({ where: { locationName: { not: null } }, orderBy, take: limit, select: { locationName: true, locationUrl: true, createdAt: true } })
  return [...activities, ...events.map(({ locationName, ...event }) => ({ ...event, location: locationName }))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
}

const DETAIL_SELECT = {
  ...LIST_SELECT,
  updatedAt: true,
  content: true,
  afterParty: true,
  user: { select: PERSON_SELECT },
  participants: { select: { userId: true, status: true, createdAt: true, user: { select: PERSON_SELECT } }, orderBy: { createdAt: 'asc' } },
  comments: { select: { id: true, content: true, createdAt: true, user: { select: PERSON_SELECT } }, orderBy: { createdAt: 'asc' } },
} as const

export async function findScheduleDetail(kind: ScheduleKind, id: string, viewerId: string | null): Promise<ScheduleDetail | null> {
  const row =
    kind === 'activity'
      ? await prisma.activitySchedule.findUnique({ where: { id }, select: { ...DETAIL_SELECT, location: true } })
      : await prisma.event
          .findUnique({ where: { id }, select: { ...DETAIL_SELECT, locationName: true, songs: true } })
          .then((e) => (e ? { ...e, location: e.locationName } : null))
  if (!row) return null
  const reports = await findReports(kind === 'activity' ? [id] : [], kind === 'event' ? [id] : [])
  const songs = 'songs' in row ? parseSongs(row.songs as string | null) : []
  return {
    ...toSummary(kind, row, viewerId, reports),
    version: scheduleVersion(row.updatedAt, songs),
    content: row.content,
    afterParty: row.afterParty,
    songs,
    attendees: row.participants.map((p) => ({ user: p.user, status: toAttendanceStatus(p.status) })),
    comments: row.comments,
    createdBy: row.user,
  }
}

export async function createSchedule(input: ScheduleInput, userId: string): Promise<string> {
  if (input.kind === 'activity') {
    const created = await prisma.activitySchedule.create({
      data: { title: input.title, date: input.date, endsAt: input.endsAt, afterParty: input.afterParty, location: input.location, locationUrl: input.locationUrl, content: input.content, userId },
      select: { id: true },
    })
    return created.id
  }
  const created = await prisma.event.create({
    data: {
      title: input.title,
      date: input.date,
      endsAt: input.endsAt,
      afterParty: input.afterParty,
      locationName: input.location,
      locationUrl: input.locationUrl,
      content: input.content,
      songs: input.songs.length > 0 ? JSON.stringify(input.songs) : null,
      userId,
    },
    select: { id: true },
  })
  return created.id
}

/**
 * 読んだあとに更新されていたら、何も変えずに false を返す
 * @param expected 読んだときの更新時刻と課題曲。担当に入る・外れる操作は更新時刻を変えないので、課題曲も読んだときのままかを確かめる
 */
export async function updateSchedule(id: string, input: ScheduleInput, expected: Pick<ScheduleBeforeEdit, 'updatedAt' | 'songs'>): Promise<boolean> {
  const where = { id, updatedAt: expected.updatedAt }
  if (input.kind === 'activity') {
    const { count } = await prisma.activitySchedule.updateMany({
      where,
      data: { title: input.title, date: input.date, endsAt: input.endsAt, afterParty: input.afterParty, location: input.location, locationUrl: input.locationUrl, content: input.content },
    })
    return count === 1
  }
  const { count } = await prisma.event.updateMany({
    where: { ...where, songs: expected.songs },
    data: {
      title: input.title,
      date: input.date,
      endsAt: input.endsAt,
      afterParty: input.afterParty,
      locationName: input.location,
      locationUrl: input.locationUrl,
      content: input.content,
      songs: input.songs.length > 0 ? JSON.stringify(input.songs) : null,
    },
  })
  return count === 1
}

/** 予定を消して、消した時点の題名・日時・場所を返す。予定が無ければ null */
export async function deleteSchedule(kind: ScheduleKind, id: string): Promise<Pick<ScheduleBeforeEdit, 'title' | 'date' | 'endsAt' | 'location'> | null> {
  const select = { title: true, date: true, endsAt: true }
  try {
    if (kind === 'activity') return await prisma.activitySchedule.delete({ where: { id }, select: { ...select, location: true } })
    const { locationName, ...rest } = await prisma.event.delete({ where: { id }, select: { ...select, locationName: true } })
    return { ...rest, location: locationName }
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') return null
    throw err
  }
}

/** 渡した ID のうち、いまも存在する予定の ID を返す */
export async function findExistingScheduleIds(kind: ScheduleKind, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const rows =
    kind === 'activity'
      ? await prisma.activitySchedule.findMany({ where: { id: { in: ids } }, select: { id: true } })
      : await prisma.event.findMany({ where: { id: { in: ids } }, select: { id: true } })
  return rows.map((row) => row.id)
}

/** 予定の題名・場所と、課題曲の曲名（活動報告を探すときに使う） */
export async function findScheduleWords(kind: ScheduleKind, ids: string[]): Promise<{ id: string; title: string; location: string | null; songs: string[] }[]> {
  if (ids.length === 0) return []
  if (kind === 'activity') {
    const rows = await prisma.activitySchedule.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, location: true } })
    return rows.map((row) => ({ ...row, songs: [] }))
  }
  const rows = await prisma.event.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, locationName: true, songs: true } })
  return rows.map(({ locationName, songs, ...row }) => ({ ...row, location: locationName, songs: parseSongs(songs).map((song) => song.title) }))
}

/** 予定の、いまの題名・日時・場所・懇親会。消された予定は入らない */
export async function findSchedulePlans(kind: ScheduleKind, ids: string[]): Promise<(SchedulePlan & { id: string })[]> {
  if (ids.length === 0) return []
  const select = { id: true, title: true, date: true, endsAt: true, locationUrl: true, afterParty: true }
  if (kind === 'activity') return prisma.activitySchedule.findMany({ where: { id: { in: ids } }, select: { ...select, location: true } })
  const rows = await prisma.event.findMany({ where: { id: { in: ids } }, select: { ...select, locationName: true } })
  return rows.map(({ locationName, ...row }) => ({ ...row, location: locationName }))
}

/** songs は、保存されている課題曲（JSON 文字列）のまま。練習の予定と、課題曲の無いライブは null */
type ScheduleBeforeEdit = { title: string; date: Date | null; endsAt: Date | null; location: string | null; locationUrl: string | null; updatedAt: Date; songs: string | null }

/** 編集・削除の前の内容（地図の URL を作り直すか、メンバーに知らせる変更かの判断に使う）。予定が無ければ null */
export async function findScheduleForEdit(kind: ScheduleKind, id: string): Promise<ScheduleBeforeEdit | null> {
  const select = { title: true, date: true, endsAt: true, locationUrl: true, updatedAt: true }
  if (kind === 'activity') {
    const activity = await prisma.activitySchedule.findUnique({ where: { id }, select: { ...select, location: true } })
    return activity && { ...activity, songs: null }
  }
  const row = await prisma.event.findUnique({ where: { id }, select: { ...select, locationName: true, songs: true } })
  if (!row) return null
  const { locationName, ...rest } = row
  return { ...rest, location: locationName }
}

export type ScheduleAnswers = { kind: ScheduleKind; id: string; title: string; date: Date | null; endsAt: Date | null; location: string | null; createdAt: Date; answeredUserIds: string[] }

/** 期間内の予定と、出欠を答えた人（未定・不参加も含む）の ID。日付の近い順 */
export async function findScheduleAnswers(range: { from: Date; before: Date }): Promise<ScheduleAnswers[]> {
  const where = { date: { gte: range.from, lt: range.before } }
  const select = { id: true, title: true, date: true, endsAt: true, createdAt: true, participants: { select: { userId: true } } }
  const activities = await prisma.activitySchedule.findMany({ where, select: { ...select, location: true } })
  const events = await prisma.event.findMany({ where, select: { ...select, locationName: true } })
  return [
    ...activities.map(({ participants, ...row }) => ({ ...row, kind: 'activity' as const, answeredUserIds: participants.map((p) => p.userId) })),
    ...events.map(({ participants, locationName, ...row }) => ({ ...row, kind: 'event' as const, location: locationName, answeredUserIds: participants.map((p) => p.userId) })),
  ].sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0))
}

/** 予定の日時だけを取り出す。予定が無ければ null */
export async function findScheduleDate(kind: ScheduleKind, id: string): Promise<{ date: Date | null } | null> {
  return kind === 'activity'
    ? prisma.activitySchedule.findUnique({ where: { id }, select: { date: true } })
    : prisma.event.findUnique({ where: { id }, select: { date: true } })
}

/** 出欠を登録する。すでに答えていれば上書きする（1人1件は UNIQUE 制約で守られている） */
export async function upsertAttendance(kind: ScheduleKind, scheduleId: string, userId: string, status: AttendanceStatus): Promise<void> {
  if (kind === 'activity') {
    await prisma.activityParticipant.upsert({
      where: { activityScheduleId_userId: { activityScheduleId: scheduleId, userId } },
      update: { status },
      create: { activityScheduleId: scheduleId, userId, status },
    })
    return
  }
  await prisma.eventParticipant.upsert({
    where: { eventId_userId: { eventId: scheduleId, userId } },
    update: { status },
    create: { eventId: scheduleId, userId, status },
  })
}

/** 出欠を「未回答」に戻す */
export async function deleteAttendance(kind: ScheduleKind, scheduleId: string, userId: string): Promise<void> {
  if (kind === 'activity') await prisma.activityParticipant.deleteMany({ where: { activityScheduleId: scheduleId, userId } })
  else await prisma.eventParticipant.deleteMany({ where: { eventId: scheduleId, userId } })
}

export async function createScheduleComment(kind: ScheduleKind, scheduleId: string, userId: string, content: string): Promise<void> {
  await prisma.comment.create({
    data: kind === 'activity' ? { content, userId, activityScheduleId: scheduleId } : { content, userId, eventId: scheduleId },
  })
}

/** 予定のコメント。削除できるか判断するために投稿者も返す */
export async function findScheduleComment(id: string) {
  return prisma.comment.findUnique({ where: { id }, select: { id: true, userId: true, activityScheduleId: true, eventId: true } })
}

export async function deleteComment(id: string): Promise<void> {
  await prisma.comment.delete({ where: { id } })
}

/** 日程調整の確定で予定を作るとき、回答をまとめて出欠として入れる */
export async function createScheduleWithAttendance(
  input: ScheduleInput,
  userId: string,
  attendance: { userId: string; status: AttendanceStatus }[],
  tx: Pick<Prisma.TransactionClient, 'activitySchedule' | 'event'> = prisma
): Promise<string> {
  if (input.kind === 'activity') {
    const created = await tx.activitySchedule.create({
      data: {
        title: input.title, date: input.date, endsAt: input.endsAt, afterParty: input.afterParty, location: input.location, locationUrl: input.locationUrl, content: input.content, userId,
        participants: { create: attendance },
      },
      select: { id: true },
    })
    return created.id
  }
  const created = await tx.event.create({
    data: {
      title: input.title, date: input.date, endsAt: input.endsAt, afterParty: input.afterParty, locationName: input.location, locationUrl: input.locationUrl, content: input.content,
      songs: input.songs.length > 0 ? JSON.stringify(input.songs) : null, userId,
      participants: { create: attendance },
    },
    select: { id: true },
  })
  return created.id
}
