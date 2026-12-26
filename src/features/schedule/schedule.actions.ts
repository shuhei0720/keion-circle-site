'use server'

import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { actionError, formText, refreshSite, runButtonAction } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { schedulePath } from './schedule.logic'
import {
  addScheduleComment,
  answerAttendance,
  createScheduleAsAdmin,
  deleteScheduleAsAdmin,
  notifyScheduleCreated,
  removeScheduleComment,
  updateScheduleAsAdmin,
} from './schedule.service'
import type { ScheduleKind } from './schedule.types'

/** 予定の作成・更新（管理者） */
export async function saveScheduleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser('/schedule')
  const id = formText(formData, 'targetId')
  const raw = {
    kind: formText(formData, 'kind'),
    title: formText(formData, 'title'),
    date: formText(formData, 'date'),
    location: formText(formData, 'location'),
    locationUrl: formText(formData, 'locationUrl'),
    content: formText(formData, 'content'),
    songs: formText(formData, 'songs') || '[]',
  }
  let path: string
  try {
    if (id) {
      const updated = await updateScheduleAsAdmin(actor, id, raw, formText(formData, 'baseVersion'))
      path = schedulePath(updated.kind, updated.id)
    } else {
      const created = await createScheduleAsAdmin(actor, raw)
      path = schedulePath(created.kind, created.id)
      // お知らせメールは応答を返したあとに送る。失敗しても予定の登録は成功のままにする
      after(() => notifyScheduleCreated(actor.id, created.kind, created.id, created.input).catch((err) => log.error('schedule.notify', err, { scheduleId: created.id })))
    }
  } catch (err) {
    return actionError('schedule.save', err)
  }
  refreshSite()
  redirect(path)
}

export async function deleteScheduleAction(kind: ScheduleKind, id: string): Promise<void> {
  const actor = await requireUser('/schedule')
  await runButtonAction('schedule.delete', () => deleteScheduleAsAdmin(actor, kind, id))
  redirect('/schedule')
}

/** 出欠を答える。押したボタンの値（yes / maybe / no / clear）で決まる */
export async function answerAttendanceAction(kind: ScheduleKind, id: string, formData: FormData): Promise<void> {
  const actor = await requireUser(schedulePath(kind, id))
  await runButtonAction('schedule.attendance', () => answerAttendance(actor, kind, id, formText(formData, 'status'), new Date()))
}

export async function addScheduleCommentAction(kind: ScheduleKind, id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(schedulePath(kind, id))
  try {
    await addScheduleComment(actor, kind, id, formText(formData, 'content'))
  } catch (err) {
    return actionError('schedule.comment', err)
  }
  refreshSite()
  return { error: null }
}

export async function deleteScheduleCommentAction(commentId: string): Promise<void> {
  const actor = await requireUser('/schedule')
  await runButtonAction('schedule.comment.delete', () => removeScheduleComment(actor, commentId))
}
