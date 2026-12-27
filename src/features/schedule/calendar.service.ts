// 予定をカレンダーアプリに登録する機能（1人ずつの URL と、その中身）。
import { randomBytes } from 'node:crypto'
import { NotFoundError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import type { Actor } from '@/lib/session'
import { addDays, instantToWallClock, startOfDay } from '@/lib/wallclock'
import { calendarTokenExists, createCalendarToken, findCalendarEntries, findCalendarToken, replaceCalendarToken } from './calendar.repository'
import { buildCalendarFeed, schedulePath } from './schedule.logic'

/** 載せる予定の、いちばん古い日（何日前か） */
const PAST_DAYS = 365

/** URL の鍵。知っている人はログインなしで予定を読めるので、推測できない長さにする */
const newToken = () => randomBytes(32).toString('base64url')
const TOKEN_FORMAT = /^[\w-]{43}$/

/** 自分用の URL。まだ無ければ作る */
export async function getCalendarUrl(actor: Actor): Promise<string> {
  let token = await findCalendarToken(actor.id)
  if (!token) {
    await createCalendarToken(actor.id, newToken())
    token = await findCalendarToken(actor.id)
  }
  // ほかの画面で、ちょうど消された人
  if (!token) throw new NotFoundError('メンバーが見つかりませんでした')
  return `${siteBaseUrl()}/api/schedule/calendar/${token}.ics`
}

/** URL を作り直す。前の URL で登録したカレンダーは、更新されなくなる */
export async function renewCalendarUrl(actor: Actor): Promise<void> {
  await replaceCalendarToken(actor.id, newToken())
}

/** カレンダーアプリに返す中身。URL が正しくなければ NotFoundError */
export async function getCalendarFeed(token: string, now: Date): Promise<string> {
  if (!TOKEN_FORMAT.test(token) || !(await calendarTokenExists(token))) throw new NotFoundError('この URL は使えません')
  const entries = await findCalendarEntries(addDays(startOfDay(instantToWallClock(now)), -PAST_DAYS))
  return buildCalendarFeed(entries.map((entry) => ({ ...entry, detailUrl: `${siteBaseUrl()}${schedulePath(entry.kind, entry.id)}` })))
}
