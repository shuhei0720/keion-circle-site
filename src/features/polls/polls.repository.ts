// 日程調整のデータベースの読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PERSON_SELECT } from '@/features/members/members.types'
import { isAttendanceStatus, isScheduleKind } from '@/features/schedule/schedule.logic'
import type { ScheduleKind } from '@/features/schedule/schedule.types'
import { nameKey } from './guests.logic'
import { toPollStatus } from './polls.logic'
import type { AnswerValue, PollDetail, PollGuestRow, PollInput, PollOptionRef, PollPeriod, PollSummary } from './polls.types'

/** トランザクションの中でも外でも使えるようにする */
type PollTx = Prisma.TransactionClient

function scheduleRef(row: { activityScheduleId: string | null; eventId: string | null }): { kind: ScheduleKind; id: string } | null {
  if (row.activityScheduleId) return { kind: 'activity', id: row.activityScheduleId }
  if (row.eventId) return { kind: 'event', id: row.eventId }
  return null
}

/** 確定した候補の日時。未確定なら null */
const decidedPeriod = (row: { decidedOptionId: string | null; options: PollOptionRef[] }): PollPeriod | null => row.options.find((option) => option.id === row.decidedOptionId) ?? null

const toAnswers = (rows: { optionId: string; value: string }[]): Record<string, AnswerValue> =>
  Object.fromEntries(rows.filter((row) => isAttendanceStatus(row.value)).map((row) => [row.optionId, row.value as AnswerValue]))

const OPTION_SELECT = { id: true, startsAt: true, endsAt: true } as const

const GUEST_SELECT = { id: true, name: true, comment: true, answers: { select: { optionId: true, value: true } } } as const

const toGuest = (row: Prisma.PollGuestGetPayload<{ select: typeof GUEST_SELECT }>): PollGuestRow => ({ ...row, answers: toAnswers(row.answers) })

/** 一覧。guestNames は、ログインせずに答えた人の名前（見ている人が、自分の名前で答えていたかを確かめる） */
export async function findPolls(viewerId: string, limit = 100): Promise<(PollSummary & { guestNames: string[] })[]> {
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
      options: { orderBy: { startsAt: 'asc' }, select: OPTION_SELECT },
      _count: { select: { responses: true } },
      guests: { select: { name: true } },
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
    lastOptionAt: row.options.at(-1)?.startsAt ?? null,
    responseCount: row._count.responses + row.guests.length,
    answeredByViewer: row.responses.length > 0,
    guestNames: row.guests.map((guest) => guest.name),
    decided: decidedPeriod(row),
    schedule: scheduleRef(row),
    scheduleDeleted: false,
  }))
}

/** 締切が期間内の、受付中の日程調整と、だれがどの候補に答えたか（before は含まない） */
export async function findOpenPollAnswers({ from, before }: { from: Date; before: Date }) {
  const rows = await prisma.poll.findMany({
    where: { status: 'open', deadline: { gte: from, lt: before } },
    orderBy: { deadline: 'asc' },
    select: {
      id: true,
      title: true,
      deadline: true,
      createdAt: true,
      options: { select: OPTION_SELECT },
      responses: { select: { userId: true, answers: { select: { optionId: true, value: true } } } },
      guests: { select: GUEST_SELECT },
    },
  })
  return rows.map((row) => ({
    ...row,
    deadline: row.deadline!,
    responses: row.responses.map((response) => ({ user: { id: response.userId }, answers: toAnswers(response.answers) })),
    guests: row.guests.map(toGuest),
  }))
}

/** 終わりの時刻がある候補の日時。新しく作った順 */
export async function findRecentPeriods(limit = 60): Promise<PollPeriod[]> {
  return prisma.pollOption.findMany({ where: { endsAt: { not: null } }, orderBy: [{ createdAt: 'desc' }, { startsAt: 'asc' }], take: limit, select: { startsAt: true, endsAt: true } })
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
      afterParty: true,
      locationUrl: true,
      deadline: true,
      status: true,
      decidedOptionId: true,
      activityScheduleId: true,
      eventId: true,
      shareKey: true,
      createdAt: true,
      updatedAt: true,
      user: { select: PERSON_SELECT },
      options: { orderBy: { startsAt: 'asc' }, select: OPTION_SELECT },
      responses: {
        orderBy: { createdAt: 'asc' },
        select: { comment: true, updatedAt: true, user: { select: PERSON_SELECT }, answers: { select: { optionId: true, value: true } } },
      },
      guests: { orderBy: { createdAt: 'asc' }, select: GUEST_SELECT },
    },
  })
  if (!row) return null
  return {
    id: row.id,
    version: row.updatedAt.toISOString(),
    title: row.title,
    description: row.description,
    kind: isScheduleKind(row.kind) ? row.kind : 'activity',
    location: row.location,
    afterParty: row.afterParty,
    locationUrl: row.locationUrl,
    deadline: row.deadline,
    status: toPollStatus(row.status),
    decidedOptionId: row.decidedOptionId,
    decided: decidedPeriod(row),
    schedule: scheduleRef(row),
    scheduleDeleted: false,
    createdBy: row.user,
    createdAt: row.createdAt,
    options: row.options,
    responses: row.responses.map((response) => ({
      user: response.user,
      comment: response.comment,
      updatedAt: response.updatedAt,
      answers: toAnswers(response.answers),
    })),
    shareKey: row.shareKey,
    guests: row.guests.map(toGuest),
  }
}

export async function createPoll(input: PollInput, userId: string): Promise<string> {
  const created = await prisma.poll.create({
    data: {
      title: input.title,
      description: input.description,
      kind: input.kind,
      location: input.location,
      afterParty: input.afterParty,
      locationUrl: input.locationUrl,
      deadline: input.deadline,
      userId,
      options: { create: input.options },
    },
    select: { id: true },
  })
  return created.id
}

/**
 * 日程調整の行を、この取引が終わるまで押さえる。
 * 確定と、回答・編集が同時に来たときに、1つずつ順番に処理させるため
 * （押さえないと、確定の直前に入った回答が、予定の出欠に取り込まれないことがある）。
 */
export async function lockPoll(tx: PollTx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Poll" WHERE "id" = ${id} FOR UPDATE`
}

/**
 * 受付中の日程調整を編集する。候補は入力の一覧に合わせる（残った候補への回答はそのまま、外した候補への回答は消える）。
 * 候補は始まりの日時で見分けるので、終わりだけを変えたときは、回答が残る。
 * 受付中でなくなっていたり、expectedUpdatedAt のあとに更新されていたりしたら、何も変えずに false を返す。
 * 候補を外した結果、答えが1つも残らなくなった回答は消す（「回答済み」のまま残って、未回答の人に見えなくなるため）。
 */
export async function updatePoll(id: string, input: PollInput, expectedUpdatedAt: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockPoll(tx, id)
    const { count } = await tx.poll.updateMany({
      where: { id, status: 'open', updatedAt: expectedUpdatedAt },
      data: { title: input.title, description: input.description, kind: input.kind, location: input.location, locationUrl: input.locationUrl, afterParty: input.afterParty, deadline: input.deadline },
    })
    if (count === 0) return false
    await tx.pollOption.deleteMany({ where: { pollId: id, startsAt: { notIn: input.options.map(({ startsAt }) => startsAt) } } })
    const kept = await tx.pollOption.findMany({ where: { pollId: id }, select: OPTION_SELECT })
    for (const option of kept) {
      const endsAt = input.options.find(({ startsAt }) => startsAt.getTime() === option.startsAt.getTime())?.endsAt ?? null
      if (endsAt?.getTime() !== option.endsAt?.getTime()) await tx.pollOption.update({ where: { id: option.id }, data: { endsAt } })
    }
    await tx.pollOption.createMany({ data: input.options.map((option) => ({ pollId: id, ...option })), skipDuplicates: true })
    await tx.pollResponse.deleteMany({ where: { pollId: id, answers: { none: {} } } })
    await tx.pollGuest.deleteMany({ where: { pollId: id, answers: { none: {} } } })
    return true
  })
}

export async function deletePoll(id: string): Promise<void> {
  await prisma.poll.delete({ where: { id } })
}

/**
 * 回答を保存する。すでに答えていれば置き換える（1人1件は UNIQUE 制約で守られている）。
 * 保存の直前に、受付中であることと、候補がいまもあることを確かめる。
 * @param ownName この人だけの名前。はじめて保存するときは、ログインせずにこの名前で入れた回答を、本人のものとみなして置き換える（残すと、2人に数える）。
 *   もう答えている人には使わない（あとから名前が同じになっただけの、別の人の回答かもしれない）
 * @returns saved: 保存した / closed: 受付が終わっていた / changed: 答えた候補が無くなっていた
 */
export async function saveResponse(pollId: string, userId: string, answers: Record<string, AnswerValue>, comment: string | null, ownName: string | null = null): Promise<'saved' | 'closed' | 'changed'> {
  return prisma.$transaction(async (tx) => {
    await lockPoll(tx, pollId)
    const poll = await tx.poll.findUnique({ where: { id: pollId }, select: { status: true, options: { select: { id: true } }, guests: { select: { id: true, name: true } }, responses: { where: { userId }, select: { id: true } } } })
    if (!poll || poll.status !== 'open') return 'closed'
    const current = new Set(poll.options.map((option) => option.id))
    const rows = Object.entries(answers)
    if (rows.some(([optionId]) => !current.has(optionId))) return 'changed'
    const response = await tx.pollResponse.upsert({
      where: { pollId_userId: { pollId, userId } },
      update: { comment },
      create: { pollId, userId, comment },
      select: { id: true },
    })
    await tx.pollAnswer.deleteMany({ where: { responseId: response.id } })
    await tx.pollAnswer.createMany({ data: rows.map(([optionId, value]) => ({ responseId: response.id, optionId, value })) })
    const replaced = ownName && poll.responses.length === 0 ? poll.guests.filter((guest) => nameKey(guest.name) === nameKey(ownName)) : []
    if (replaced.length > 0) await tx.pollGuest.deleteMany({ where: { id: { in: replaced.map((guest) => guest.id) } } })
    return 'saved'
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

/** 受付中に戻す。from の状態で、version（確かめたときの updatedAt）から変わっていないときだけ。決めた分（決めた候補と、作った予定へのつながり）は消す */
export async function markReopened(id: string, from: 'canceled' | 'decided', version: Date): Promise<boolean> {
  const result = await prisma.poll.updateMany({ where: { id, status: from, updatedAt: version }, data: { status: 'open', decidedOptionId: null, activityScheduleId: null, eventId: null } })
  return result.count === 1
}

export function runInTransaction<T>(fn: (tx: PollTx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn)
}

/** ログインせずに自分の名前で答えていた人の回答を、本人の回答に移す（日程を決めるときに呼ぶ。あとで名簿が変わっても、だれの回答かが変わらない） */
export async function moveGuestsToMembers(tx: PollTx, pollId: string, pairs: { userId: string; guest: PollGuestRow }[]): Promise<void> {
  for (const { userId, guest } of pairs) {
    await tx.pollResponse.create({
      data: { pollId, userId, comment: guest.comment, answers: { create: Object.entries(guest.answers).map(([optionId, value]) => ({ optionId, value })) } },
    })
  }
  if (pairs.length > 0) await tx.pollGuest.deleteMany({ where: { id: { in: pairs.map(({ guest }) => guest.id) } } })
}
