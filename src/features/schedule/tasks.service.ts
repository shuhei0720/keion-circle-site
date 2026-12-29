// 予定の準備と担当に関するユースケース（手順と認可）。
import { assertAdmin } from '@/lib/authorize'
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { sendNotice } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { listActiveMembers, listNotificationRecipients } from '@/features/members/members.service'
import { headlineText } from './notices.logic'
import { isScheduleKind, schedulePath } from './schedule.logic'
import { findScheduleDate } from './schedule.repository'
import { getScheduleHeadline } from './schedule.service'
import { BOOKING_TASK, assignedTitles, canAssignTask, canFinishTask, parseTaskTitles } from './tasks.logic'
import { createAssignedTask, createTasks, deleteTask, findOpenTasks, findTasks, setTaskAssignee, setTaskDoneAt, withLockedTasks } from './tasks.repository'
import type { Assigned, AssigneeChange, OpenTask, ScheduleTarget, ScheduleTask } from './tasks.types'

const MISSING = '準備が見つかりませんでした。ページを読み込み直してください'

/** ボタンに埋め込んだ値は、送る人が書き換えられる。文字でない ID を、データベースの検索の条件として読ませない */
function assertIds(target: ScheduleTarget, taskIds: string[] = []): void {
  if (!isScheduleKind(target.kind) || ![target.id, ...taskIds].every((id) => typeof id === 'string' && id !== '')) throw new NotFoundError(MISSING)
}

const viewerOf = (actor: Actor) => ({ id: actor.id, isAdmin: isAdminRole(actor.role) })

export function listScheduleTasks(_viewer: Actor, target: ScheduleTarget): Promise<ScheduleTask[]> {
  return findTasks(target)
}

/** ホームに出すもとになる、まだ済んでいない準備。管理者には、担当のいないものも返す */
export function listOpenTasks(viewer: Actor): Promise<OpenTask[]> {
  return findOpenTasks(viewer.id, isAdminRole(viewer.role))
}

/** 足す準備を読む。保存はしない */
export async function readNewTasks(actor: Actor, target: ScheduleTarget, text: string): Promise<string[]> {
  assertAdmin(actor)
  assertIds(target)
  if (!(await findScheduleDate(target.kind, target.id))) throw new NotFoundError('予定が見つかりませんでした')
  return parseTaskTitles(text, (await findTasks(target)).map((task) => task.title))
}

/** @returns 足した準備の名前 */
export async function addScheduleTasks(actor: Actor, target: ScheduleTarget, text: string): Promise<string[]> {
  const titles = await readNewTasks(actor, target, text)
  await createTasks(target, titles)
  return titles
}

/**
 * 日程を決めた人の「やること」に、スタジオの予約を入れる。
 * 「だれが決めてよいか」は日程調整の側で確かめてあるので、ここでは役割を問わない。予定の作成と同じトランザクションで行う
 */
export function addBookingTask(actor: Actor, target: ScheduleTarget, tx: Parameters<typeof createAssignedTask>[0]): Promise<void> {
  return createAssignedTask(tx, target, BOOKING_TASK, actor.id)
}

/**
 * 担当を決める・入る・外れる。1つでも、画面を開いたあとに別の人に変わっていたら、何も保存しない。
 * もう頼まれたとおりになっているもの（返事が届かずに押し直した、ほかの管理者が同じ人に決めた）は、そのままにする
 * @returns 新しく担当になった人と、その人の準備。呼ぶ側が notifyTasksAssigned で知らせる
 */
export async function assignScheduleTasks(actor: Actor, target: ScheduleTarget, requested: AssigneeChange[]): Promise<Assigned[]> {
  const taskIds = requested.map((change) => change.taskId)
  assertIds(target, taskIds)
  if (new Set(taskIds).size !== taskIds.length) throw new ValidationError('同じ準備が2回入っています。ページを読み込み直してください')
  const changes = requested.filter((change) => change.from !== change.to)
  if (changes.length === 0) return []
  if (!changes.every((change) => canAssignTask(viewerOf(actor), change))) throw new ForbiddenError()
  const members = new Set((await listActiveMembers()).map((member) => member.id))
  if (changes.some(({ to }) => to !== null && !members.has(to))) throw new NotFoundError('選んだメンバーが見つかりません。担当は保存していません。確かめて、もう一度保存してください')
  return withLockedTasks(target, async (tx, tasks) => {
    const saved: AssigneeChange[] = []
    for (const change of changes) {
      const task = tasks.find((row) => row.id === change.taskId)
      if (!task) throw new NotFoundError('ほかの人が消した準備があります。担当は保存していません。確かめて、もう一度保存してください')
      const current = task.assignee?.id ?? null
      if (current === change.to) continue
      if (task.doneAt || current !== change.from) throw new ValidationError('ほかの人が先に変更した準備があります。担当は保存していません。確かめて、もう一度保存してください')
      await setTaskAssignee(tx, task.id, change.to)
      saved.push(change)
    }
    if (saved.length > 0) log.info('schedule.task.assign', { userId: actor.id, kind: target.kind, scheduleId: target.id, count: saved.length })
    return assignedTitles(saved, tasks)
  })
}

/** 済みにする・取り消す。もう済んでいるときは、時刻を変えない */
export async function finishScheduleTask(actor: Actor, target: ScheduleTarget, taskId: string, done: boolean, now: Date): Promise<void> {
  assertIds(target, [taskId])
  await withLockedTasks(target, async (tx, tasks) => {
    const task = tasks.find((row) => row.id === taskId)
    if (!task) throw new NotFoundError(MISSING)
    if (!canFinishTask(viewerOf(actor), task)) throw new ForbiddenError()
    if (done === Boolean(task.doneAt)) return
    await setTaskDoneAt(tx, taskId, done ? now : null)
    log.info('schedule.task.finish', { userId: actor.id, kind: target.kind, scheduleId: target.id, taskId, done })
  })
}

export async function removeScheduleTask(actor: Actor, target: ScheduleTarget, taskId: string): Promise<void> {
  assertAdmin(actor)
  assertIds(target, [taskId])
  if (!(await deleteTask(target, taskId))) throw new NotFoundError(MISSING)
  log.info('schedule.task.delete', { userId: actor.id, kind: target.kind, scheduleId: target.id })
}

/** 担当になった人へ、準備の名前を知らせる。自分で決めた本人には送らない */
export async function notifyTasksAssigned(actorId: string, target: ScheduleTarget, assigned: Assigned[]): Promise<void> {
  const titles = new Map(assigned.map((item) => [item.userId, item.titles]))
  const recipients = (await listNotificationRecipients(actorId)).filter((person) => titles.has(person.id))
  const schedule = recipients.length > 0 ? await getScheduleHeadline(target.kind, target.id) : null
  if (!schedule) return
  await sendNotice(
    recipients.map((person) => ({ ...person, lines: [`準備の担当になりました。\n${titles.get(person.id)!.map((title) => `・${title}`).join('\n')}`] })),
    {
      subject: `【BOLD軽音】準備の担当「${schedule.title}」`,
      lines: [headlineText(schedule), '終わったら、予定のページで「済みにする」を押してください。'],
      linkLabel: '予定を見る',
      path: schedulePath(target.kind, target.id),
    }
  )
}
