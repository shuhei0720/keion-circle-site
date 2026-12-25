// 日程調整のデータベースの読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PERSON_SELECT } from '@/features/members/members.types'
import { isAttendanceStatus, isScheduleKind } from '@/features/schedule/schedule.logic'
import type { ScheduleKind } from '@/features/schedule/schedule.types'
import { toPollStatus } from './polls.logic'
import type { AnswerValue, PollDetail, PollInput, PollSummary } from './polls.types'

/** トランザクションの中でも外でも使えるようにする */
export type PollTx = Prisma.TransactionClient

function scheduleRef(row: { activityScheduleId: string | null; eventId: string | null }): { kind: ScheduleKind; id: string } | null {
  if (row.activityScheduleId) return { kind: 'activity', id: row.activityScheduleId }
  if (row.eventId) return { kind: 'event', id: row.eventId }
  return null
}

export async function findPolls(viewerId: string, limit = 100): Promise<PollSummary[]> {
  const rows = await prisma.poll.findMany({
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      title: true,
      status: true,
      deadline: true,
      createdAt: true,
      decidedOptionId: true,
      activityScheduleId: true,
      eventId: true,
      user: { select: PERSON_SELECT },
      options: { select: { id: true, startsAt: true } },
      _count: { select: { responses: true } },
      responses: { where: { userId: viewerId }, select: { id: true } },
    },
  })
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: toPollStatus(row.status),
    deadline: row.deadline,
    createdAt: row.createdAt,
    createdBy: row.user,
    optionCount: row.options.length,
    responseCount: row._count.responses,
    answeredByViewer: row.responses.length > 0,
    decidedAt: row.options.find((o) => o.id === row.decidedOptionId)?.startsAt ?? null,
    schedule: scheduleRef(row),
  }))
}

export async function findPollDetail(id: string, tx: PollTx = prisma): Promise<PollDetail | null> {
  const row = await tx.poll.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      description: true,
      kind: true,
      location: true,
      locationUrl: true,
      deadline: true,
      status: true,
      decidedOptionId: true,
      activityScheduleId: true,
      eventId: true,
      createdAt: true,
      user: { select: PERSON_SELECT },
      options: { orderBy: { startsAt: 'asc' }, select: { id: true, startsAt: true } },
      responses: {
        orderBy: { createdAt: 'asc' },
        select: { comment: true, updatedAt: true, user: { select: PERSON_SELECT }, answers: { select: { optionId: true, value: true } } },
      },
    },
  })
  if (!row) return null
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    kind: isScheduleKind(row.kind) ? row.kind : 'activity',
    location: row.location,
    locationUrl: row.locationUrl,
    deadline: row.deadline,
    status: toPollStatus(row.status),
    decidedOptionId: row.decidedOptionId,
    schedule: scheduleRef(row),
    createdBy: row.user,
    createdAt: row.createdAt,
    options: row.options,
    responses: row.responses.map((response) => ({
      user: response.user,
      comment: response.comment,
      updatedAt: response.updatedAt,
      answers: Object.fromEntries(response.answers.filter((a) => isAttendanceStatus(a.value)).map((a) => [a.optionId, a.value as AnswerValue])),
    })),
  }
}

export async function createPoll(input: PollInput, userId: string): Promise<string> {
  const created = await prisma.poll.create({
    data: {
      title: input.title,
      description: input.description,
      kind: input.kind,
      location: input.location,
      locationUrl: input.locationUrl,
      deadline: input.deadline,
      userId,
      options: { create: input.options.map((startsAt) => ({ startsAt })) },
    },
    select: { id: true },
  })
  return created.id
}

/**
 * 日程調整を更新する。候補は入力の一覧に合わせる
 * （残った候補への回答はそのまま、外した候補への回答は消える）。
 */
export async function updatePoll(id: string, input: PollInput): Promise<void> {
  await prisma.$transaction([
    prisma.pollOption.deleteMany({ where: { pollId: id, startsAt: { notIn: input.options } } }),
    prisma.pollOption.createMany({ data: input.options.map((startsAt) => ({ pollId: id, startsAt })), skipDuplicates: true }),
    prisma.poll.update({
      where: { id },
      data: { title: input.title, description: input.description, kind: input.kind, location: input.location, locationUrl: input.locationUrl, deadline: input.deadline },
    }),
  ])
}

export async function deletePoll(id: string): Promise<void> {
  await prisma.poll.delete({ where: { id } })
}

/** 回答を保存する。すでに答えていれば置き換える（1人1件は UNIQUE 制約で守られている） */
export async function saveResponse(pollId: string, userId: string, answers: Record<string, AnswerValue>, comment: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const response = await tx.pollResponse.upsert({
      where: { pollId_userId: { pollId, userId } },
      update: { comment },
      create: { pollId, userId, comment },
      select: { id: true },
    })
    await tx.pollAnswer.deleteMany({ where: { responseId: response.id } })
    await tx.pollAnswer.createMany({ data: Object.entries(answers).map(([optionId, value]) => ({ responseId: response.id, optionId, value })) })
  })
}

export async function deleteResponse(pollId: string, userId: string): Promise<void> {
  await prisma.pollResponse.deleteMany({ where: { pollId, userId } })
}

/**
 * 受付中の日程調整を「決定」にする。受付中でなければ false を返す
 * （2人が同時に確定を押しても、予定が2つできないようにするための確認）。
 */
export async function markDecided(tx: PollTx, id: string, optionId: string, schedule: { kind: ScheduleKind; id: string }): Promise<boolean> {
  const result = await tx.poll.updateMany({
    where: { id, status: 'open' },
    data: {
      status: 'decided',
      decidedOptionId: optionId,
      kind: schedule.kind,
      activityScheduleId: schedule.kind === 'activity' ? schedule.id : null,
      eventId: schedule.kind === 'event' ? schedule.id : null,
    },
  })
  return result.count === 1
}

/** 受付中の日程調整を「中止」にする。受付中でなければ false */
export async function markCanceled(id: string): Promise<boolean> {
  const result = await prisma.poll.updateMany({ where: { id, status: 'open' }, data: { status: 'canceled' } })
  return result.count === 1
}

/** 中止した日程調整を、受付中に戻す */
export async function markReopened(id: string): Promise<boolean> {
  const result = await prisma.poll.updateMany({ where: { id, status: 'canceled' }, data: { status: 'open' } })
  return result.count === 1
}

export function runInTransaction<T>(fn: (tx: PollTx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn)
}

/** その人が since 以降に作った日程調整の件数（中止・削除していないものを数える） */
export async function countPollsCreatedSince(userId: string, since: Date): Promise<number> {
  return prisma.poll.count({ where: { userId, createdAt: { gte: since } } })
}

/** 回答を待っている日程調整のうち、見ている人がまだ答えていないものの件数 */
export async function countUnansweredPolls(userId: string): Promise<number> {
  return prisma.poll.count({ where: { status: 'open', responses: { none: { userId } } } })
}
