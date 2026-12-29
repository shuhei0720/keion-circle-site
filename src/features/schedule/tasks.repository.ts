// 予定の準備のデータベースの読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PERSON_SELECT } from '@/features/members/members.types'
import type { OpenTask, ScheduleTarget, ScheduleTask } from './tasks.types'

/** トランザクションの中でも外でも使えるようにする */
type TaskTx = Prisma.TransactionClient

const parentOf = ({ kind, id }: ScheduleTarget) => (kind === 'activity' ? { activityScheduleId: id } : { eventId: id })

/** 足した順 */
export async function findTasks(target: ScheduleTarget, tx: TaskTx = prisma): Promise<ScheduleTask[]> {
  const rows = await tx.scheduleTask.findMany({
    where: parentOf(target),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, title: true, doneAt: true, user: { select: PERSON_SELECT } },
  })
  return rows.map(({ user, ...task }) => ({ ...task, assignee: user }))
}

/**
 * 予定の準備をすべて押さえてから、中身を読んで処理する。
 * 担当に入る・決める・済みにするが同時に来たときに、1つずつ順番に行うため。
 */
export function withLockedTasks<T>(target: ScheduleTarget, run: (tx: TaskTx, tasks: ScheduleTask[]) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    if (target.kind === 'activity') await tx.$queryRaw`SELECT "id" FROM "ScheduleTask" WHERE "activityScheduleId" = ${target.id} ORDER BY "id" FOR UPDATE`
    else await tx.$queryRaw`SELECT "id" FROM "ScheduleTask" WHERE "eventId" = ${target.id} ORDER BY "id" FOR UPDATE`
    return run(tx, await findTasks(target, tx))
  })
}

/** 担当の決まった準備を1つ足す */
export async function createAssignedTask(tx: TaskTx, target: ScheduleTarget, title: string, userId: string): Promise<void> {
  await tx.scheduleTask.create({ data: { ...parentOf(target), title, userId } })
}

/** 書いた順に並ぶように、1ミリ秒ずつずらす。同じ名前のものは足さない */
export async function createTasks(target: ScheduleTarget, titles: string[]): Promise<void> {
  const start = Date.now()
  await prisma.scheduleTask.createMany({ data: titles.map((title, i) => ({ ...parentOf(target), title, createdAt: new Date(start + i) })), skipDuplicates: true })
}

export async function setTaskAssignee(tx: TaskTx, id: string, userId: string | null): Promise<void> {
  await tx.scheduleTask.update({ where: { id }, data: { userId } })
}

export async function setTaskDoneAt(tx: TaskTx, id: string, doneAt: Date | null): Promise<void> {
  await tx.scheduleTask.update({ where: { id }, data: { doneAt } })
}

export async function deleteTask(target: ScheduleTarget, id: string): Promise<boolean> {
  const { count } = await prisma.scheduleTask.deleteMany({ where: { id, ...parentOf(target) } })
  return count === 1
}

/** この人が担当の、まだ済んでいない準備。unassigned なら、担当のいないものも入れる */
export async function findOpenTasks(userId: string, unassigned: boolean): Promise<OpenTask[]> {
  const schedule = { select: { id: true, title: true, date: true } } as const
  const rows = await prisma.scheduleTask.findMany({
    where: { doneAt: null, OR: [{ userId }, ...(unassigned ? [{ userId: null }] : [])] },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, title: true, userId: true, activitySchedule: schedule, event: schedule },
  })
  return rows.flatMap(({ userId: assigneeId, activitySchedule, event, ...task }): OpenTask[] => {
    if (activitySchedule) return [{ ...task, assigneeId, schedule: { kind: 'activity', ...activitySchedule } }]
    return event ? [{ ...task, assigneeId, schedule: { kind: 'event', ...event } }] : []
  })
}
