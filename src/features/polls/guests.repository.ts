// サイトに登録していない人の回答の、データベースの読み書き。
import { prisma } from '@/lib/prisma'
import type { ScheduleKind } from '@/features/schedule/schedule.types'
import { MAX_GUESTS, nameKey } from './guests.logic'
import { lockPoll } from './polls.repository'
import type { AnswerValue } from './polls.types'

export async function findPollIdByKey(shareKey: string): Promise<string | null> {
  return (await prisma.poll.findUnique({ where: { shareKey }, select: { id: true } }))?.id ?? null
}

/** 確定して、この予定を作った日程調整 */
export async function findPollIdBySchedule({ kind, id }: { kind: ScheduleKind; id: string }): Promise<string | null> {
  const where = kind === 'activity' ? { activityScheduleId: id } : { eventId: id }
  return (await prisma.poll.findFirst({ where: { ...where, status: 'decided' }, select: { id: true } }))?.id ?? null
}

type SaveResult = { saved: string } | { taken: string } | 'closed' | 'changed' | 'member' | 'full' | 'gone'

/**
 * 登録していない人の回答を保存する。保存の直前に、受付中であることと、候補がいまもあることを確かめる。
 * @param guestId 直す回答。新しく答えるときは null
 * @returns saved: 保存した回答の ID / closed: 受付が終わっていた / changed: 答えた候補が無くなっていた / taken: 同じ名前の回答がある（その回答の ID）/ member: 同じ名前のメンバーが、ログインして答えている / full: 人数の上限 / gone: 直す回答が消されていた
 */
export async function saveGuest(pollId: string, guestId: string | null, input: { name: string; answers: Record<string, AnswerValue>; comment: string | null }): Promise<SaveResult> {
  return prisma.$transaction(async (tx) => {
    await lockPoll(tx, pollId)
    const poll = await tx.poll.findUnique({
      where: { id: pollId },
      select: { status: true, options: { select: { id: true } }, guests: { select: { id: true, name: true } }, responses: { select: { user: { select: { name: true } } } } },
    })
    if (!poll || poll.status !== 'open') return 'closed'
    const current = new Set(poll.options.map((option) => option.id))
    const rows = Object.entries(input.answers)
    if (rows.some(([optionId]) => !current.has(optionId))) return 'changed'
    const before = poll.guests.find((guest) => guest.id === guestId)
    if (guestId && !before) return 'gone'
    const sameName = ({ name }: { name: string | null }) => nameKey(name) === nameKey(input.name)
    const taken = poll.guests.find((guest) => guest !== before && sameName(guest))
    if (taken) return { taken: taken.id }
    if (!(before && sameName(before)) && poll.responses.some(({ user }) => sameName(user))) return 'member'
    if (!before && poll.guests.length >= MAX_GUESTS) return 'full'

    const data = { name: input.name, comment: input.comment }
    const { id } = before ? await tx.pollGuest.update({ where: { id: before.id }, data, select: { id: true } }) : await tx.pollGuest.create({ data: { ...data, pollId }, select: { id: true } })
    await tx.pollGuestAnswer.deleteMany({ where: { guestId: id } })
    await tx.pollGuestAnswer.createMany({ data: rows.map(([optionId, value]) => ({ guestId: id, optionId, value })) })
    return { saved: id }
  })
}

/** 受付中の日程調整から、登録していない人の回答を消す。受付中でなければ false */
export async function deleteGuest(pollId: string, guestId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockPoll(tx, pollId)
    const poll = await tx.poll.findUnique({ where: { id: pollId }, select: { status: true } })
    if (poll?.status !== 'open') return false
    await tx.pollGuest.deleteMany({ where: { id: guestId, pollId } })
    return true
  })
}
