// サイトに登録していない人が、回答用のリンクから日程調整を見て答えるユースケース。
// ログインしていないので、Actor の代わりに、リンクの鍵を知っていることを確かめる。
import { NotFoundError, ValidationError } from '@/lib/errors'
import { isKnownAddress } from '@/lib/login-guard'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import type { AttendanceStatus, ScheduleKind } from '@/features/schedule/schedule.types'
import { GUEST_SAVES_PER_HOUR, MAX_GUESTS, parseGuestName } from './guests.logic'
import { deleteGuest, findPollIdByKey, findPollIdBySchedule, saveGuest } from './guests.repository'
import { OPTIONS_CHANGED, parseAnswers } from './polls.logic'
import { findPollDetail } from './polls.repository'
import { presentPoll } from './polls.service'
import type { PollDetail } from './polls.types'

const HOUR_MS = 60 * 60 * 1000
const CLOSED = 'この日程調整は受付を終了しています'

/** 回答用のリンクから開く。鍵が違えば、見つからないことにする。決まったあとは、ログインしている人と同じく、予定のいまの内容を出す（予定のページは開けないので、ここが唯一の知らせ） */
export async function getPollByKey(shareKey: unknown): Promise<PollDetail> {
  const id = typeof shareKey === 'string' && shareKey ? await findPollIdByKey(shareKey) : null
  const poll = id ? await findPollDetail(id) : null
  if (!poll) throw new NotFoundError('日程調整が見つかりませんでした')
  return presentPoll(poll)
}

/** @param address 接続元。いたずらで大量に書き込まれるのを止める */
async function limitSaves(address: string, now: Date): Promise<void> {
  if (!isKnownAddress(address)) return
  const allowed = await takeQuota([{ key: rateLimitKey('poll-guest', address), limit: GUEST_SAVES_PER_HOUR }], HOUR_MS, now)
  if (!allowed) throw new ValidationError('入力の回数が多すぎます。時間をおいてやり直してください。')
}

/** 同じ名前の回答が、もうある。その回答を直す所へ案内できるように、回答の ID を持つ */
export class TakenNameError extends ValidationError {
  constructor(
    message: string,
    readonly guestId: string,
  ) {
    super(message)
  }
}

/** 登録していない人の回答を保存する。guestId が空なら、新しく答える */
export async function saveGuestAnswer(shareKey: unknown, raw: { guestId: unknown; name: unknown; answers: Record<string, unknown>; comment: unknown }, address: string, now: Date): Promise<{ id: string; name: string }> {
  const poll = await getPollByKey(shareKey)
  if (poll.status !== 'open') throw new ValidationError(CLOSED)
  const name = parseGuestName(raw.name)
  const parsed = parseAnswers(raw.answers, poll.options.map((o) => o.id), raw.comment)
  await limitSaves(address, now)
  const result = await saveGuest(poll.id, typeof raw.guestId === 'string' && raw.guestId ? raw.guestId : null, { name, ...parsed })
  if (result === 'closed') throw new ValidationError(CLOSED)
  if (result === 'changed') throw new ValidationError(OPTIONS_CHANGED)
  if (typeof result === 'object' && 'taken' in result) throw new TakenNameError(`「${name}」は回答済みです。別の人なら、名前を変えてください。`, result.taken)
  if (result === 'member') throw new ValidationError(`「${name}」は、ログインして回答済みです。直すときは、ログインしてください。別の人なら、名前を変えてください。`)
  if (result === 'full') throw new ValidationError(`ログインせずに答えられるのは${MAX_GUESTS}人までです`)
  if (result === 'gone') throw new ValidationError('この回答は削除されました。ページを開き直して、入力し直してください。')
  return { id: result.saved, name }
}

/** 登録していない人の回答を消す。回数の上限は付けない（いたずらを片付ける人が、先に止まる） */
export async function deleteGuestAnswer(shareKey: unknown, guestId: unknown): Promise<void> {
  const poll = await getPollByKey(shareKey)
  if (typeof guestId !== 'string') throw new ValidationError('消す回答の指定が正しくありません')
  // もう消えている。回数の上限が無いので、行を押さえる前に戻る
  if (!poll.guests.some((guest) => guest.id === guestId)) return
  if (!(await deleteGuest(poll.id, guestId))) throw new ValidationError(CLOSED)
}

/** 日程調整から作った予定に、登録していない人がどう答えていたか */
export async function listScheduleGuests(schedule: { kind: ScheduleKind; id: string }): Promise<{ name: string; status: AttendanceStatus }[]> {
  const id = await findPollIdBySchedule(schedule)
  const poll = id ? await findPollDetail(id) : null
  if (!poll?.decidedOptionId) return []
  return poll.guests.flatMap(({ name, answers }) => {
    const status = answers[poll.decidedOptionId!]
    return status ? [{ name, status }] : []
  })
}
