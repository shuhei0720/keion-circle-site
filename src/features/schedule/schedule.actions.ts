'use server'

import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { actionError, formText, refreshSite, runButtonAction } from '@/lib/action'
import type { FormState } from '@/lib/form-state'
import { log } from '@/lib/logging/logger'
import { requireUser } from '@/lib/session'
import { renameVideoSongs } from '@/features/posts/post-songs.service'
import { renewCalendarUrl } from './calendar.service'
import { ownPartKey, renamedSongs } from './event-songs.logic'
import { joinEventSong, leaveEventSong } from './event-songs.service'
import { proxyResultText, type ProxyResult } from './proxy-attendance.logic'
import { answerAttendanceForMany } from './proxy-attendance.service'
import { instrumentName, pickedInstrument, scheduleListPath, schedulePath } from './schedule.logic'
import {
  addScheduleComment,
  answerAttendance,
  createScheduleAsAdmin,
  deleteScheduleAsAdmin,
  notifyScheduleCancelled,
  notifyScheduleChanged,
  notifyScheduleCreated,
  removeScheduleComment,
  updateScheduleAsAdmin,
} from './schedule.service'
import type { JoinSongState, ProxyAttendanceState, ScheduleKind, SongRef } from './schedule.types'

/** 予定の作成・更新（管理者） */
export async function saveScheduleAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireUser(scheduleListPath(formText(formData, 'kind') === 'event' ? 'event' : 'activity'))
  const id = formText(formData, 'targetId')
  const raw = {
    kind: formText(formData, 'kind'),
    title: formText(formData, 'title'),
    date: formText(formData, 'date'),
    endTime: formText(formData, 'endTime'),
    afterParty: formText(formData, 'afterParty'),
    location: formText(formData, 'location'),
    locationUrl: formText(formData, 'locationUrl'),
    content: formText(formData, 'content'),
    songs: formText(formData, 'songs') || '[]',
  }
  let path: string
  try {
    if (id) {
      const now = new Date()
      const { kind, change } = await updateScheduleAsAdmin(actor, id, raw, formText(formData, 'baseVersion'), now)
      // 予定はもう保存してある。ここで止めると、保存できなかったように見え、変更のお知らせも送られない
      if (kind === 'event') await renameVideoSongs(actor, id, renamedSongs(raw.songs)).catch((err) => log.error('schedule.songs.rename', err, { scheduleId: id }))
      path = schedulePath(kind, id)
      if (change) after(() => notifyScheduleChanged(actor.id, kind, id, change, now).catch((err) => log.error('schedule.notify', err, { scheduleId: id })))
    } else {
      const now = new Date()
      const created = await createScheduleAsAdmin(actor, raw)
      path = schedulePath(created.kind, created.id)
      // お知らせメールは応答を返したあとに送る。失敗しても予定の登録は成功のままにする
      after(() => notifyScheduleCreated(actor.id, created.kind, created.id, created.input, now).catch((err) => log.error('schedule.notify', err, { scheduleId: created.id })))
    }
  } catch (err) {
    return actionError('schedule.save', err)
  }
  refreshSite()
  redirect(path)
}

export async function deleteScheduleAction(kind: ScheduleKind, id: string): Promise<void> {
  const actor = await requireUser(scheduleListPath(kind))
  await runButtonAction('schedule.delete', async () => {
    const cancelled = await deleteScheduleAsAdmin(actor, kind, id, new Date())
    if (cancelled) after(() => notifyScheduleCancelled(actor.id, kind, cancelled).catch((err) => log.error('schedule.notify', err, { scheduleId: id })))
  })
  redirect(scheduleListPath(kind))
}

/** 出欠を答える。押したボタンの値（yes / maybe / no / clear）で決まる */
export async function answerAttendanceAction(kind: ScheduleKind, id: string, formData: FormData): Promise<void> {
  const actor = await requireUser(schedulePath(kind, id))
  await runButtonAction('schedule.attendance', () => answerAttendance(actor, kind, id, formText(formData, 'status'), new Date()))
}

/** ほかの人の出欠を、まとめて代わりに入れる（管理者） */
export async function answerAttendanceForAction(kind: ScheduleKind, id: string, _prev: ProxyAttendanceState, formData: FormData): Promise<ProxyAttendanceState> {
  const actor = await requireUser(schedulePath(kind, id))
  const changes = formData.getAll('member').map((userId) => ({ userId: String(userId), from: formText(formData, `from:${userId}`), to: formText(formData, `to:${userId}`) }))
  let result: ProxyResult
  try {
    result = await answerAttendanceForMany(actor, { kind, id, changes }, new Date())
  } catch (err) {
    // 途中まで保存できていることがある。画面の「もとの答え」を、いまの答えにそろえる
    refreshSite()
    return actionError('schedule.attendance.proxy', err)
  }
  refreshSite()
  return { error: null, message: proxyResultText(result) }
}

/** ライブの課題曲の担当に、自分が入る。曲は「何番目:題名」の形で届く */
export async function joinEventSongAction(eventId: string, _prev: JoinSongState, formData: FormData): Promise<JoinSongState> {
  const actor = await requireUser(schedulePath('event', eventId))
  const [index, ...title] = formText(formData, 'song').split(':')
  const song = { index: index ? Number(index) : -1, title: title.join(':') }
  let instrument: string
  try {
    instrument = await joinEventSong(actor, eventId, song, pickedInstrument(formText(formData, 'instrument'), formText(formData, 'instrumentName')), new Date())
  } catch (err) {
    return actionError('schedule.song.join', err)
  }
  refreshSite()
  return { error: null, message: `「${song.title || '曲名なし'}」の${instrumentName(instrument)}に入りました。`, joined: ownPartKey(song, instrument) }
}

/** 課題曲の担当から、自分を外す */
export async function leaveEventSongAction(eventId: string, song: SongRef, instrument: string): Promise<void> {
  const actor = await requireUser(schedulePath('event', eventId))
  await runButtonAction('schedule.song.leave', () => leaveEventSong(actor, eventId, song, instrument, new Date()))
}

/** カレンダーに登録する、自分用の URL を作り直す */
export async function renewCalendarUrlAction(): Promise<FormState> {
  const actor = await requireUser('/profile')
  try {
    await renewCalendarUrl(actor)
  } catch (err) {
    return actionError('schedule.calendar.renew', err)
  }
  refreshSite()
  return { error: null, saved: true }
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
