// 予定に関するユースケース（手順と認可）。
import { NotFoundError, ValidationError } from '@/lib/errors'
import { assertAdmin, assertOwnerOrAdmin } from '@/lib/authorize'
import { sendNotice, siteBaseUrl } from '@/lib/notifications'
import type { Actor } from '@/lib/session'
import { formatWallClock, isPastDay } from '@/lib/wallclock'
import { listNotificationRecipients } from '@/features/members/members.service'
import { KIND_LABEL, buildIcs, isAttendanceStatus, isScheduleKind, parseScheduleInput, refreshMapUrl, schedulePath } from './schedule.logic'
import {
  createSchedule,
  createScheduleComment,
  createScheduleWithAttendance,
  deleteAttendance,
  deleteComment,
  deleteSchedule,
  findExistingScheduleIds,
  findScheduleComment,
  findScheduleDetail,
  findScheduleDate,
  findScheduleLocation,
  findSchedules,
  updateSchedule,
  upsertAttendance,
} from './schedule.repository'
import type { AttendanceStatus, ScheduleDetail, ScheduleInput, ScheduleKind, ScheduleSummary } from './schedule.types'

type RawScheduleInput = Parameters<typeof parseScheduleInput>[0]

/** すべての予定（見ている人の出欠つき）。並び順と振り分けは呼び出し側で決める */
export function listSchedules(viewer: Actor, range: { from?: Date; before?: Date } = {}): Promise<ScheduleSummary[]> {
  return findSchedules(viewer.id, range)
}

export async function getSchedule(viewer: Actor, kind: ScheduleKind, id: string): Promise<ScheduleDetail> {
  const detail = await findScheduleDetail(kind, id, viewer.id)
  if (!detail) throw new NotFoundError('予定が見つかりませんでした')
  return detail
}

/** カレンダーアプリに取り込むためのデータ（.ics）を作る */
export async function getScheduleIcs(viewer: Actor, kind: unknown, id: string): Promise<string> {
  if (!isScheduleKind(kind)) throw new ValidationError('予定の種類が正しくありません')
  const schedule = await getSchedule(viewer, kind, id)
  if (!schedule.date) throw new ValidationError('日時が決まっていない予定は、カレンダーに入れられません')
  return buildIcs({ id: schedule.id, title: schedule.title, date: schedule.date, location: schedule.location }, `${siteBaseUrl()}${schedulePath(kind, id)}`, new Date())
}

async function loadSchedule(kind: unknown, id: string): Promise<{ kind: ScheduleKind; date: Date | null }> {
  if (!isScheduleKind(kind)) throw new ValidationError('予定の種類が正しくありません')
  const schedule = await findScheduleDate(kind, id)
  if (!schedule) throw new NotFoundError('予定が見つかりませんでした')
  return { kind, date: schedule.date }
}

async function assertScheduleExists(kind: unknown, id: string): Promise<ScheduleKind> {
  return (await loadSchedule(kind, id)).kind
}

export async function createScheduleAsAdmin(actor: Actor, raw: RawScheduleInput): Promise<{ kind: ScheduleKind; id: string; input: ScheduleInput }> {
  assertAdmin(actor)
  const input = parseScheduleInput(raw)
  const id = await createSchedule(input, actor.id)
  return { kind: input.kind, id, input }
}

/**
 * 日程調整の確定から予定を作る。回答を出欠としてまとめて入れる。
 * 「誰が確定してよいか」は日程調整の側で確かめてあるので、ここでは役割を問わない。
 * 日程調整の更新と同じトランザクションで実行できるよう、tx を受け取る。
 */
export function createScheduleFromPoll(
  actor: Actor,
  input: ScheduleInput,
  attendance: { userId: string; status: AttendanceStatus }[],
  tx: Parameters<typeof createScheduleWithAttendance>[3]
): Promise<string> {
  return createScheduleWithAttendance(input, actor.id, attendance, tx)
}

export async function updateScheduleAsAdmin(actor: Actor, id: string, raw: RawScheduleInput): Promise<{ kind: ScheduleKind; id: string }> {
  assertAdmin(actor)
  const input = parseScheduleInput(raw)
  const previous = await findScheduleLocation(input.kind, id)
  if (!previous) throw new NotFoundError('予定が見つかりませんでした')
  // 場所だけ書き換えたときに、地図が前の場所を指したままにならないようにする
  await updateSchedule(id, { ...input, locationUrl: refreshMapUrl(input, previous) })
  return { kind: input.kind, id }
}

/**
 * 渡した予定のうち、いまも存在するものを返す（`種類:ID` の形の集合）。
 * 日程調整や活動報告は、予定が削除されたあとも、その予定の ID を覚えている。
 * リンクを出す前にこれで確かめて、「見つかりません」のページへ案内しないようにする。
 */
export async function findExistingSchedules(refs: { kind: ScheduleKind; id: string }[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (const kind of ['activity', 'event'] as const) {
    const ids = [...new Set(refs.filter((ref) => ref.kind === kind).map((ref) => ref.id))]
    for (const id of await findExistingScheduleIds(kind, ids)) found.add(scheduleKey({ kind, id }))
  }
  return found
}

export const scheduleKey = (ref: { kind: ScheduleKind; id: string }) => `${ref.kind}:${ref.id}`

/** お知らせメールに載せる、予定の題名・日時・場所。予定が無ければ null */
export async function getScheduleHeadline(kind: ScheduleKind, id: string): Promise<{ title: string; date: Date | null; location: string | null } | null> {
  const schedule = await findScheduleDetail(kind, id, null)
  return schedule ? { title: schedule.title, date: schedule.date, location: schedule.location } : null
}

export async function deleteScheduleAsAdmin(actor: Actor, kind: unknown, id: string): Promise<void> {
  assertAdmin(actor)
  await deleteSchedule(await assertScheduleExists(kind, id), id)
}

/**
 * 出欠を答える。status が null なら未回答に戻す。
 * 予定の日のうちは答えられる（遅れて参加する人や、当日の変更のため）。日が変わったら締め切る。
 */
export async function answerAttendance(actor: Actor, kind: unknown, id: string, status: unknown, now: Date): Promise<void> {
  const { kind: validKind, date } = await loadSchedule(kind, id)
  if (date && isPastDay(date, now)) throw new ValidationError('終わった予定の出欠は変えられません')
  if (status === null || status === '' || status === 'clear') {
    await deleteAttendance(validKind, id, actor.id)
    return
  }
  if (!isAttendanceStatus(status)) throw new ValidationError('出欠の値が正しくありません')
  await upsertAttendance(validKind, id, actor.id, status)
}

export async function addScheduleComment(actor: Actor, kind: unknown, id: string, content: unknown): Promise<void> {
  const text = typeof content === 'string' ? content.trim() : ''
  if (!text) throw new ValidationError('コメントを入力してください')
  if (text.length > 1000) throw new ValidationError('コメントは1000文字以内で入力してください')
  await createScheduleComment(await assertScheduleExists(kind, id), id, actor.id, text)
}

/** コメントを削除する。書いた本人と管理者だけ */
export async function removeScheduleComment(actor: Actor, commentId: string): Promise<void> {
  const comment = await findScheduleComment(commentId)
  if (!comment || (!comment.activityScheduleId && !comment.eventId)) throw new NotFoundError('コメントが見つかりませんでした')
  assertOwnerOrAdmin(actor, comment.userId)
  await deleteComment(commentId)
}

/** 新しい予定のお知らせメールを送る。作成した本人には送らない */
export async function notifyScheduleCreated(actorId: string, kind: ScheduleKind, id: string, input: Pick<ScheduleInput, 'title' | 'date' | 'location'>): Promise<void> {
  const recipients = await listNotificationRecipients(actorId)
  await sendNotice(recipients, {
    subject: `【BOLD軽音】${KIND_LABEL[kind]}の予定「${input.title}」`,
    lines: [
      `新しい${kind === 'event' ? 'イベント' : '活動の予定'}が登録されました。`,
      [`${input.title}`, `日時: ${formatWallClock(input.date, 'full')}`, ...(input.location ? [`場所: ${input.location}`] : [])].join('\n'),
      '参加・未定・不参加を、サイトから答えてください。',
    ],
    linkLabel: '予定を見て出欠を答える',
    path: schedulePath(kind, id),
  })
}
