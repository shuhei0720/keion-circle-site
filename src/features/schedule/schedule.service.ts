// 予定に関するユースケース（手順と認可）。
import { UpdatedSinceOpenedError, NotFoundError, ValidationError } from '@/lib/errors'
import { assertAdmin, assertOwnerOrAdmin } from '@/lib/authorize'
import { log } from '@/lib/logging/logger'
import { sendNotice, siteBaseUrl } from '@/lib/notifications'
import type { Actor } from '@/lib/session'
import { hasPassed, isPastDay } from '@/lib/wallclock'
import { listActiveMembers, listNotificationRecipients } from '@/features/members/members.service'
import type { PersonRef } from '@/features/members/members.types'
import { afterPartyLabel } from './after-party.logic'
import { scheduleVersion, withMemberChanges } from './event-songs.logic'
import { announcedCancellation, announcedChange, changeText, headlineText, type ScheduleChange, type ScheduleHeadline } from './notices.logic'
import { KIND_LABEL, buildIcs, isAttendanceStatus, isScheduleKind, parseScheduleInput, parseSongs, refreshMapUrl, scheduleListPath, schedulePath } from './schedule.logic'
import {
  createSchedule,
  createScheduleComment,
  createScheduleWithAttendance,
  deleteAttendance,
  deleteComment,
  deleteSchedule,
  findExistingScheduleIds,
  findSchedulePlans,
  findScheduleWords,
  findScheduleComment,
  findScheduleDetail,
  findScheduleDate,
  findScheduleForEdit,
  findSchedules,
  updateSchedule,
  upsertAttendance,
} from './schedule.repository'
import type { AttendanceStatus, ScheduleDetail, ScheduleInput, ScheduleKind, SchedulePlan, ScheduleSummary, ScheduleWords } from './schedule.types'

type RawScheduleInput = Parameters<typeof parseScheduleInput>[0]

/** 予定（見ている人の出欠つき）。kind を渡さなければ、練習とライブの両方。並び順と振り分けは呼び出し側で決める */
export function listSchedules(viewer: Actor, filter: { from?: Date; before?: Date; kind?: ScheduleKind } = {}): Promise<ScheduleSummary[]> {
  return findSchedules(viewer.id, filter)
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
  if (!schedule.date) throw new ValidationError('日時が未定の予定はカレンダーに追加できません')
  return buildIcs({ id: schedule.id, title: schedule.title, date: schedule.date, endsAt: schedule.endsAt, location: schedule.location }, `${siteBaseUrl()}${schedulePath(kind, id)}`, new Date())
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

/**
 * @param baseVersion 編集画面を開いたときの version（getSchedule が返す）。その後にほかの人が更新していたら、保存しない。メンバーが課題曲の担当に入った・外れただけなら、保存する
 * @returns change は、メンバーに知らせる変更（日時・場所）があったときだけ入る。呼ぶ側が notifyScheduleChanged で送る
 */
export async function updateScheduleAsAdmin(
  actor: Actor,
  id: string,
  raw: RawScheduleInput,
  baseVersion: string,
  now: Date
): Promise<{ kind: ScheduleKind; id: string; change: ScheduleChange | null }> {
  assertAdmin(actor)
  const input = parseScheduleInput(raw)
  const previous = await findScheduleForEdit(input.kind, id)
  if (!previous) throw new NotFoundError('予定が見つかりませんでした')
  const current = parseSongs(previous.songs)
  if (previous.updatedAt.toISOString() !== baseVersion.split(' ')[0]) throw new UpdatedSinceOpenedError('予定')
  // メンバーが担当に入った・外れただけなら、断らない。開いたあとの分を、送られた課題曲に重ねる
  const merged = withMemberChanges(raw.songs, current)
  // 開いたときの担当が届いていないとき（AI からの変更など）は重ねられないので、担当が変わっていたら断る
  if (!merged && scheduleVersion(previous.updatedAt, current) !== baseVersion) throw new UpdatedSinceOpenedError('予定')
  const songs = merged ? parseScheduleInput({ ...raw, songs: merged }).songs : input.songs
  // 場所だけ書き換えたときに、地図が前の場所を指したままにならないようにする
  const saved = await updateSchedule(id, { ...input, songs, locationUrl: refreshMapUrl(input, previous) }, previous)
  // 確かめてから書き込むまでの間に更新された場合
  if (!saved) throw new UpdatedSinceOpenedError('予定')
  return { kind: input.kind, id, change: announcedChange(previous, input, now) }
}

/**
 * 渡した予定のうち、いまも存在するものを返す（`種類:ID` の形の集合）。
 * 日程調整や活動報告は、予定が削除されたあとも、その予定の ID を覚えている。
 * リンクを出す前にこれで確かめて、「見つかりません」のページへ案内しないようにする。
 */
export async function findExistingSchedules(refs: ScheduleRef[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (const kind of ['activity', 'event'] as const) {
    for (const id of await findExistingScheduleIds(kind, idsOf(refs, kind))) found.add(scheduleKey({ kind, id }))
  }
  return found
}

type ScheduleRef = { kind: ScheduleKind; id: string }
const idsOf = (refs: ScheduleRef[], kind: ScheduleKind) => [...new Set(refs.filter((ref) => ref.kind === kind).map((ref) => ref.id))]
export const scheduleKey = (ref: ScheduleRef) => `${ref.kind}:${ref.id}`

/** 予定の題名・場所・課題曲の曲名を、`scheduleKey` で引けるようにして返す。消された予定は入らない */
export async function listScheduleWords(_actor: Actor, refs: ScheduleRef[]): Promise<Map<string, ScheduleWords>> {
  const found = new Map<string, ScheduleWords>()
  for (const kind of ['activity', 'event'] as const) {
    for (const { id, ...words } of await findScheduleWords(kind, idsOf(refs, kind))) found.set(scheduleKey({ kind, id }), words)
  }
  return found
}

/** 予定の、いまの題名・日時・場所・懇親会を、`scheduleKey` で引けるようにして返す。消された予定は入らない（日程調整が、決まった内容として出す。ログインしていない人のページでも使う） */
export async function listSchedulePlans(refs: ScheduleRef[]): Promise<Map<string, SchedulePlan>> {
  const found = new Map<string, SchedulePlan>()
  for (const kind of ['activity', 'event'] as const) {
    for (const { id, ...plan } of await findSchedulePlans(kind, idsOf(refs, kind))) found.set(scheduleKey({ kind, id }), plan)
  }
  return found
}

/** お知らせメールに載せる、予定の題名・日時・場所。予定が無ければ null */
export async function getScheduleHeadline(kind: ScheduleKind, id: string): Promise<ScheduleHeadline | null> {
  const schedule = await findScheduleDetail(kind, id, null)
  return schedule ? { title: schedule.title, date: schedule.date, endsAt: schedule.endsAt, location: schedule.location } : null
}

/** @returns メンバーに知らせる取り消しなら、消した予定の題名・日時・場所。終わった予定なら null */
export async function deleteScheduleAsAdmin(actor: Actor, kind: unknown, id: string, now: Date): Promise<ScheduleHeadline | null> {
  assertAdmin(actor)
  const deleted = isScheduleKind(kind) ? await deleteSchedule(kind, id) : null
  if (!deleted) throw new NotFoundError('予定が見つかりませんでした')
  return announcedCancellation(deleted, now)
}

/**
 * 出欠を答える。status が null なら未回答に戻す。
 * 予定の日のうちは答えられる（遅れて参加する人や、当日の変更のため）。日が変わったら締め切る。
 */
export function answerAttendance(actor: Actor, kind: unknown, id: string, status: unknown, now: Date): Promise<void> {
  return saveAttendance(actor.id, kind, id, status, now)
}

/**
 * ほかの人の出欠を、管理者が代わりに入れる（部のチャットなどで返事を聞いたとき）。締め切りと、入れられる値は、本人の回答と同じ
 * @returns 入れた人と、その人の前の答え
 */
export async function answerAttendanceFor(
  actor: Actor,
  { kind, id, userId, status }: { kind: unknown; id: string; userId: string; status: unknown },
  now: Date
): Promise<{ member: PersonRef; previous: AttendanceStatus | null }> {
  assertAdmin(actor)
  if (!isScheduleKind(kind)) throw new ValidationError('予定の種類が正しくありません')
  // 本人の回答と違い、値が抜けていたら断る（ほかの人の答えを、まちがって消さないように）
  if (status !== 'clear' && !isAttendanceStatus(status)) throw new ValidationError('出欠の値が正しくありません')
  const member = (await listActiveMembers()).find((candidate) => candidate.id === userId)
  if (!member) throw new NotFoundError('メンバーが見つかりませんでした')
  const previous = (await findScheduleDetail(kind, id, member.id))?.myStatus ?? null
  await saveAttendance(member.id, kind, id, status, now)
  log.info('schedule.attendance.proxy', { userId: actor.id, memberId: member.id, kind, scheduleId: id, before: previous, after: status })
  return { member, previous }
}

async function saveAttendance(userId: string, kind: unknown, id: string, status: unknown, now: Date): Promise<void> {
  const { kind: validKind, date } = await loadSchedule(kind, id)
  if (date && isPastDay(date, now)) throw new ValidationError('終わった予定の出欠は変更できません')
  if (status === null || status === '' || status === 'clear') {
    await deleteAttendance(validKind, id, userId)
    return
  }
  if (!isAttendanceStatus(status)) throw new ValidationError('出欠の値が正しくありません')
  await upsertAttendance(validKind, id, userId, status)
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

/** 新しい予定のお知らせメールを送る。作成した本人には送らない。もう始まった予定（あとから記録のために入れたもの）には、出欠のお願いを送らない */
export async function notifyScheduleCreated(actorId: string, kind: ScheduleKind, id: string, input: Pick<ScheduleInput, 'title' | 'date' | 'endsAt' | 'location' | 'afterParty'>, now: Date): Promise<void> {
  if (input.date && hasPassed(input.date, now)) return
  const recipients = await listNotificationRecipients(actorId)
  await sendNotice(recipients, {
    subject: `【BOLD軽音】${KIND_LABEL[kind]}の予定「${input.title}」`,
    lines: [
      `${KIND_LABEL[kind]}の予定を登録しました。`,
      [headlineText(input), ...(input.afterParty === null ? [] : [`懇親会: ${afterPartyLabel(input.afterParty)}`])].join('\n'),
      '出欠の回答をお願いします。',
    ],
    linkLabel: '出欠を回答する',
    path: schedulePath(kind, id),
  })
}

/** 日時か場所が変わったことを、メールで知らせる。変えた本人には送らない */
export async function notifyScheduleChanged(actorId: string, kind: ScheduleKind, id: string, change: ScheduleChange, now: Date): Promise<void> {
  // 過ぎた日へ直した予定は、もう出欠を変えられない
  const open = !change.after.date || !isPastDay(change.after.date, now)
  await sendNotice(await listNotificationRecipients(actorId), {
    subject: `【BOLD軽音】予定の変更「${change.after.title}」`,
    lines: [`${KIND_LABEL[kind]}の予定が変わりました。`, changeText(change), ...(open ? ['出欠が変わる人は、直してください。'] : [])],
    linkLabel: '予定を見る',
    path: schedulePath(kind, id),
  })
}

/** 予定が消されたことを、メールで知らせる。消した本人には送らない */
export async function notifyScheduleCancelled(actorId: string, kind: ScheduleKind, schedule: ScheduleHeadline): Promise<void> {
  await sendNotice(await listNotificationRecipients(actorId), {
    subject: `【BOLD軽音】予定の取り消し「${schedule.title}」`,
    lines: [`${KIND_LABEL[kind]}の予定が取り消されました。`, headlineText(schedule)],
    linkLabel: `${KIND_LABEL[kind]}の一覧を見る`,
    path: scheduleListPath(kind),
  })
}
