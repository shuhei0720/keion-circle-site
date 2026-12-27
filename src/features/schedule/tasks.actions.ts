'use server'

import { after } from 'next/server'
import { actionError, formText, formTexts, refreshSite, runButtonAction } from '@/lib/action'
import { AppError } from '@/lib/errors'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { schedulePath } from './schedule.logic'
import { addScheduleTasks, assignScheduleTasks, finishScheduleTask, notifyTasksAssigned, removeScheduleTask } from './tasks.service'
import type { ScheduleTarget } from './tasks.types'

const requireViewer = ({ kind, id }: ScheduleTarget) => requireUser(schedulePath(kind, id))

/** 断ったときも、画面を最新にする。ほかの人が先に変えたところが見えるように（入力した内容は残る） */
function refused(name: string, err: unknown): FormState {
  const state = actionError(name, err)
  if (err instanceof AppError) refreshSite()
  return state
}

/** 準備を足す（管理者） */
export async function addTasksAction(target: ScheduleTarget, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireViewer(target)
  try {
    await addScheduleTasks(actor, target, formText(formData, 'titles'))
  } catch (err) {
    return refused('schedule.task.add', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

/** 担当をまとめて決める（管理者）。準備の ID は `task`、選んだ人は `to:<ID>`、開いたときの担当は `from:<ID>` の名前で届く */
export async function assignTasksAction(target: ScheduleTarget, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireViewer(target)
  const person = (name: string) => formText(formData, name) || null
  try {
    const assigned = await assignScheduleTasks(actor, target, formTexts(formData, 'task').map((taskId) => ({ taskId, from: person(`from:${taskId}`), to: person(`to:${taskId}`) })))
    // お知らせは応答を返したあとに送る。失敗しても、担当は保存したままにする
    after(() => notifyTasksAssigned(actor.id, target, assigned).catch((err) => log.error('schedule.task.notify', err, { scheduleId: target.id })))
  } catch (err) {
    return refused('schedule.task.assign', err)
  }
  refreshSite()
  return { error: null, saved: true }
}

/** 担当のいない準備に自分が入る（join）・自分の担当から外れる */
export async function joinTaskAction(target: ScheduleTarget, taskId: string, join: boolean): Promise<void> {
  const actor = await requireViewer(target)
  await runButtonAction('schedule.task.join', () => assignScheduleTasks(actor, target, [join ? { taskId, from: null, to: actor.id } : { taskId, from: actor.id, to: null }]))
}

export async function finishTaskAction(target: ScheduleTarget, taskId: string, done: boolean): Promise<void> {
  const actor = await requireViewer(target)
  await runButtonAction('schedule.task.finish', () => finishScheduleTask(actor, target, taskId, done === true, new Date()))
}

export async function deleteTaskAction(target: ScheduleTarget, taskId: string): Promise<void> {
  const actor = await requireViewer(target)
  await runButtonAction('schedule.task.delete', () => removeScheduleTask(actor, target, taskId))
}
