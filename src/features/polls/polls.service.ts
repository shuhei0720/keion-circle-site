// 日程調整に関するユースケース（手順と認可）。
import { UpdatedSinceOpenedError, ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { sendNotice } from '@/lib/notifications'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { oneLine } from '@/lib/text'
import { formatPeriod, formatWallClock, isPastDay } from '@/lib/wallclock'
import { listActiveMembers, listNotificationRecipients } from '@/features/members/members.service'
import { parseAfterParty } from '@/features/schedule/after-party.logic'
import { KIND_LABEL, isScheduleKind, parseLocation, parseMapUrl, refreshMapUrl, schedulePath } from '@/features/schedule/schedule.logic'
import { createScheduleFromPoll, getScheduleHeadline, listSchedulePlans, scheduleKey } from '@/features/schedule/schedule.service'
import type { ScheduleKind, SchedulePlan } from '@/features/schedule/schedule.types'
import { addBookingTask } from '@/features/schedule/tasks.service'
import { asksBooking, parseBooking } from './booking.logic'
import { guestsAsMembers, nameKey, onlyMemberNamed } from './guests.logic'
import { MAX_POLLS_PER_DAY, OPTIONS_CHANGED, attendanceFromAnswers, canManagePoll, followSchedule, followScheduleInList, parseAnswers, parsePollInput } from './polls.logic'
import {
  createPoll,
  deletePoll,
  deleteResponse,
  findPollDetail,
  findPolls,
  findRecentPeriods,
  lockPoll,
  markCanceled,
  markDecided,
  markReopened,
  moveGuestsToMembers,
  runInTransaction,
  saveResponse,
  updatePoll,
} from './polls.repository'
import type { PollDetail, PollPeriod, PollSummary } from './polls.types'

type RawPollInput = Parameters<typeof parsePollInput>[0]

/**
 * 決まった日程調整を、作った予定のいまの内容に合わせる（予定が正。決めるときに直した題名・場所も、あとで直した日時も、ここで映る）。
 * 予定が削除されていたら、予定へのリンクを外す（リンクを押した先が「見つかりません」にならないようにする）。
 */
async function followSchedules<T extends { schedule: PollSummary['schedule'] }>(polls: T[], follow: (poll: T, plan: SchedulePlan | null) => T): Promise<T[]> {
  const refs = polls.flatMap((poll) => (poll.schedule ? [poll.schedule] : []))
  if (refs.length === 0) return polls
  const plans = await listSchedulePlans(refs)
  return polls.map((poll) => (poll.schedule ? follow(poll, plans.get(scheduleKey(poll.schedule)) ?? null) : poll))
}

/** 個別ページに出す形にする。ログインしていない人のページ（回答用のリンク）でも、同じものを出す */
export async function presentPoll(poll: PollDetail): Promise<PollDetail> {
  return (await followSchedules([poll], followSchedule))[0]
}

export async function listPolls(viewer: Actor): Promise<PollSummary[]> {
  const rows = await findPolls(viewer.id)
  // 自分の名前で、ログインせずに答えたものも、回答済みにする。同じ名前の人がいるかは、その名前の回答があるときだけ調べる
  const byName = (row: (typeof rows)[number]) => !row.answeredByViewer && row.guestNames.some((name) => nameKey(name) === nameKey(viewer.name))
  const isOnlyOne = rows.some(byName) && onlyMemberNamed(await listActiveMembers(), viewer.name)?.id === viewer.id
  const polls: PollSummary[] = rows.map(({ guestNames, ...row }) => ({ ...row, answeredByViewer: row.answeredByViewer || (isOnlyOne && byName({ guestNames, ...row })) }))
  return followSchedules(polls, followScheduleInList)
}

export async function getPoll(_viewer: Actor, id: string): Promise<PollDetail> {
  const poll = await findPollDetail(id)
  if (!poll) throw new NotFoundError('日程調整が見つかりませんでした')
  return presentPoll(poll)
}

/** 最近の候補で使った「何時から何時」。候補を作る画面の、時間のボタンに使う */
export function listRecentPeriods(_actor: Actor): Promise<PollPeriod[]> {
  return findRecentPeriods()
}

/** 編集・確定・中止の対象を取り出す。作った本人か管理者でなければ断る */
async function getManagedPoll(actor: Actor, id: string): Promise<PollDetail> {
  const poll = await getPoll(actor, id)
  if (!canManagePoll(actor, poll)) throw new ForbiddenError('この日程調整を変更できるのは作った人と管理者だけです')
  return poll
}

/**
 * 日程調整を作る。メンバーなら誰でも作れる。
 * 作るたびに全員へお知らせメールが届くので、メンバーが続けて作れる数には上限を付ける（管理者には付けない）。
 */
export async function createPollAsMember(actor: Actor, raw: RawPollInput, now: Date): Promise<string> {
  const input = parsePollInput(raw, { now, current: null })
  if (!isAdminRole(actor.role)) {
    // 残っている件数ではなく、作った回数を数える（作って消すのを繰り返しても、メールは飛んでいるため）
    const allowed = await takeQuota([{ key: rateLimitKey('poll-create', actor.id), limit: MAX_POLLS_PER_DAY }], 24 * 60 * 60 * 1000, now)
    if (!allowed) throw new ValidationError(`日程調整を作れるのは1日${MAX_POLLS_PER_DAY}件までです。時間をおいてやり直してください。`)
  }
  return createPoll(input, actor.id)
}

/**
 * @param baseVersion 編集画面を開いたときの version（getPoll が返す）。その後にほかの人が更新していたら、保存しない
 * @param now 過ぎた締切と、足した候補の過ぎた日時を断るための、現在の時刻。変えていない締切と、前からある候補は、過ぎていても保存できる
 */
export async function updatePollAsManager(actor: Actor, id: string, raw: RawPollInput, baseVersion: string, now: Date = new Date()): Promise<void> {
  const poll = await getManagedPoll(actor, id)
  if (poll.status !== 'open') throw new ValidationError('受付中の日程調整だけ編集できます')
  // 重ねて保存すると、ほかの人が足した候補と、そこへの回答が消える
  if (poll.version !== baseVersion) throw new UpdatedSinceOpenedError('日程調整')
  const input = parsePollInput(raw, { now, current: poll })
  const saved = await updatePoll(id, { ...input, locationUrl: refreshMapUrl(input, poll) }, new Date(poll.version))
  // 確かめてから書き込むまでの間に、更新・確定・中止された場合
  if (!saved) throw new UpdatedSinceOpenedError('日程調整')
}

export async function deletePollAsManager(actor: Actor, id: string): Promise<void> {
  await getManagedPoll(actor, id)
  await deletePoll(id)
}

/** 回答する（何度でも答え直せる）。ログインせずに自分の名前で答えていたら、その回答と置き換える */
export async function answerPoll(actor: Actor, id: string, rawAnswers: Record<string, unknown>, comment: unknown): Promise<void> {
  const poll = await getPoll(actor, id)
  if (poll.status !== 'open') throw new ValidationError('この日程調整は受付を終了しています')
  const parsed = parseAnswers(rawAnswers, poll.options.map((o) => o.id), comment)
  const isOnlyOne = onlyMemberNamed(await listActiveMembers(), actor.name)?.id === actor.id
  // 画面を開いてから答えるまでの間に、確定・中止・候補の入れ替えがあった場合は、保存しない
  const result = await saveResponse(id, actor.id, parsed.answers, parsed.comment, isOnlyOne ? actor.name : null)
  if (result === 'closed') throw new ValidationError('この日程調整は受付を終了しています')
  if (result === 'changed') throw new ValidationError(OPTIONS_CHANGED)
}

export async function withdrawAnswer(actor: Actor, id: string): Promise<void> {
  const poll = await getPoll(actor, id)
  if (poll.status !== 'open') throw new ValidationError('この日程調整は受付を終了しています')
  await deleteResponse(id, actor.id)
}

/**
 * 日程を確定する。確定した日時で予定を作り、その候補への回答を出欠として入れる。
 * 予定の作成と「決定」への切り替えは、1つのトランザクションで行う（片方だけ成功することがない）。
 * スタジオの予約がこれからなら、決めた人が担当の準備も一緒に作る。
 * @param raw locationUrl を省略すると、場所が同じなら日程調整の地図、変わっていれば新しい場所の地図になる。booking は、予約のことを聞く日程（asksBooking）だけで使う
 * @param opened baseVersion は決める画面を開いたときの version。その後に編集されていたら、古い題名・場所では作らない
 */
export async function decidePoll(
  actor: Actor,
  id: string,
  raw: { optionId: unknown; kind: unknown; title: unknown; location: unknown; locationUrl?: string; afterParty?: unknown; booking?: unknown },
  { baseVersion, now }: { baseVersion: string; now: Date }
): Promise<{ kind: ScheduleKind; id: string }> {
  const poll = await getManagedPoll(actor, id)
  if (poll.status !== 'open') throw new ValidationError('この日程調整は受付を終了しています')
  if (poll.version !== baseVersion) throw new UpdatedSinceOpenedError('日程調整')
  const option = poll.options.find((o) => o.id === raw.optionId)
  if (!option) throw new ValidationError('決める日時を選んでください')
  const kind = isScheduleKind(raw.kind) ? raw.kind : poll.kind
  const title = oneLine(raw.title) || poll.title
  if (title.length > 100) throw new ValidationError('題名は100文字以内で入力してください')
  const location = typeof raw.location === 'string' ? parseLocation(raw.location) : poll.location
  const locationUrl = raw.locationUrl === undefined && location === poll.location ? poll.locationUrl : parseMapUrl(raw.locationUrl ?? '', location)
  const afterParty = raw.afterParty === undefined ? poll.afterParty : parseAfterParty(raw.afterParty)
  const booking = asksBooking({ kind, location, isPast: isPastDay(option.startsAt, now) }) ? parseBooking(raw.booking) : null

  const members = await listActiveMembers()
  return runInTransaction(async (tx) => {
    // 確定の処理が終わるまで、回答と編集を待たせる（確定の直前に入った回答を、出欠に取りこぼさない）
    await lockPoll(tx, id)
    // 回答は、確定の直前のものを使う（確認画面を開いている間に答えた人も取り込む）
    const latest = await findPollDetail(id, tx)
    if (!latest || latest.status !== 'open') throw new ValidationError('この日程調整は受付を終了しています')
    if (latest.version !== baseVersion) throw new UpdatedSinceOpenedError('日程調整')
    const scheduleId = await createScheduleFromPoll(
      actor,
      { kind, title, date: option.startsAt, endsAt: option.endsAt, afterParty, location, locationUrl, content: poll.description, songs: [] },
      attendanceFromAnswers(latest, members, option.id),
      tx
    )
    await moveGuestsToMembers(tx, id, guestsAsMembers(members, latest).map(({ member, guest }) => ({ userId: member.id, guest })))
    const schedule = { kind, id: scheduleId }
    if (booking === 'todo') await addBookingTask(actor, schedule, tx)
    // 同時に確定が押された場合、あとから来たほうはここで弾かれ、作りかけた予定ごと取り消される
    if (!(await markDecided(tx, id, option.id, schedule))) throw new ValidationError('この日程調整は受付を終了しています')
    return schedule
  })
}

export async function cancelPoll(actor: Actor, id: string): Promise<void> {
  await getManagedPoll(actor, id)
  if (!(await markCanceled(id))) throw new ValidationError('受付中の日程調整だけ中止できます')
}

/** 受付中に戻す。中止したものと、決めたあとに予定が削除されたもの（決め直せるように）だけ。canceledOnly なら、中止したものだけ（「AIに頼む」から） */
export async function reopenPoll(actor: Actor, id: string, { canceledOnly = false } = {}): Promise<void> {
  const poll = await getManagedPoll(actor, id)
  const from = !canceledOnly && poll.status === 'decided' && poll.scheduleDeleted ? 'decided' : 'canceled'
  // 確かめたあとに、ほかの人が戻して決め直していたら（新しい予定ができている）、戻さない
  if (!(await markReopened(id, from, new Date(poll.version)))) throw new ValidationError('受付を再開できるのは、中止した日程調整と、決めたあとに予定を削除した日程調整だけです')
}

/** 新しい日程調整のお知らせメールを送る。作った本人には送らない */
export async function notifyPollCreated(actorId: string, pollId: string): Promise<void> {
  const poll = await findPollDetail(pollId)
  if (!poll || poll.status !== 'open') return
  const recipients = await listNotificationRecipients(actorId)
  await sendNotice(recipients, {
    subject: `【BOLD軽音】日程調整「${poll.title}」の回答のお願い`,
    lines: [
      '日程調整の回答をお願いします。',
      [`${poll.title}`, ...poll.options.map((o) => `・${formatPeriod(o.startsAt, o.endsAt, 'short')}`), ...(poll.deadline ? [`締切: ${formatWallClock(poll.deadline, 'shortDate')}`] : [])].join('\n'),
    ],
    linkLabel: '回答する',
    path: `/polls/${poll.id}`,
  })
}

/** 日程が決まったお知らせメールを送る。確定した本人には送らない */
export async function notifyPollDecided(actorId: string, pollId: string): Promise<void> {
  const poll = await findPollDetail(pollId)
  const option = poll?.options.find((o) => o.id === poll.decidedOptionId)
  if (!poll || !poll.schedule || !option) return
  // 題名と場所は、確定のときに直せる。メールには、実際に作られた予定のほうを書く
  const schedule = await getScheduleHeadline(poll.schedule.kind, poll.schedule.id)
  if (!schedule) return
  const recipients = await listNotificationRecipients(actorId)
  await sendNotice(recipients, {
    subject: `【BOLD軽音】「${poll.title}」の日程が決まりました`,
    lines: [
      `${KIND_LABEL[poll.schedule.kind]}の日程が決まりました。`,
      [`${schedule.title}`, `日時: ${schedule.date ? formatPeriod(schedule.date, schedule.endsAt) : formatPeriod(option.startsAt, option.endsAt)}`, ...(schedule.location ? [`場所: ${schedule.location}`] : [])].join('\n'),
      '日程調整の回答を出欠に登録しました。変更はサイトからお願いします。',
    ],
    linkLabel: '予定を見る',
    path: schedulePath(poll.schedule.kind, poll.schedule.id),
  })
}
