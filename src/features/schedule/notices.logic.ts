// 予定のお知らせ（メールと、コピーして貼る催促の文面、自動の催促を送る日）。送る処理は schedule.service.ts・reminders.service.ts と src/lib/notifications.ts。
import type { ReminderDays } from '@/lib/reminder-time'
import { formatPeriod, isPastDay } from '@/lib/wallclock'

/** お知らせに載せる、予定の題名・日時・場所 */
export type ScheduleHeadline = { title: string; date: Date | null; endsAt: Date | null; location: string | null }
export type ScheduleChange = { before: ScheduleHeadline; after: ScheduleHeadline }

const headlineOf = ({ title, date, endsAt, location }: ScheduleHeadline): ScheduleHeadline => ({ title, date, endsAt, location })
const dateText = ({ date, endsAt }: Pick<ScheduleHeadline, 'date' | 'endsAt'>) => (date ? formatPeriod(date, endsAt) : '未定')

/**
 * メンバーに知らせる変更なら、変わる前と後を返す。知らせないなら null。
 * 知らせるのは、これからの予定の日時か場所が変わったときだけ（内容の書き足しのたびに届くと、大事なお知らせが埋もれる）。
 * 日付を過ぎた日へ直したときも知らせる（予定が「これから」の一覧から消えるので、だれも気づけない）
 */
export function announcedChange(before: ScheduleHeadline, after: ScheduleHeadline, now: Date): ScheduleChange | null {
  const coming = [before.date, after.date].some((date) => date && !isPastDay(date, now))
  if (!coming) return null
  // メールに出る形で比べる（秒や前後の空白だけの違いは、読む人には同じに見える）
  const moved = dateText(before) !== dateText(after)
  const relocated = (before.location ?? '').trim() !== (after.location ?? '').trim()
  return moved || relocated ? { before: headlineOf(before), after: headlineOf(after) } : null
}

/** メンバーに知らせる取り消しなら、題名・日時・場所を返す。終わった予定を消しても知らせない */
export function announcedCancellation(schedule: ScheduleHeadline, now: Date): ScheduleHeadline | null {
  return schedule.date && isPastDay(schedule.date, now) ? null : headlineOf(schedule)
}

/** 題名・日時・場所 */
export function headlineText(schedule: ScheduleHeadline): string {
  const { title, location } = schedule
  return [title, `日時: ${dateText(schedule)}`, ...(location ? [`場所: ${location}`] : [])].join('\n')
}

/** 変わる前と後。変わっていない項目は、いまの値だけを書く */
export function changeText({ before, after }: ScheduleChange): string {
  const row = (label: string, from: string, to: string) => `${label}: ${from === to ? to : `${from} → ${to}`}`
  const places = [before.location || '未定', after.location || '未定'] as const
  return [after.title, row('日時', dateText(before), dateText(after)), ...(places.every((place) => place === '未定') ? [] : [row('場所', ...places)])].join('\n')
}

/** まだ出欠を答えていない人への、催促の文面 */
export function buildAttendanceReminderText(schedule: ScheduleHeadline, names: string[], url: string): string {
  return ['【出欠のお願い】', headlineText(schedule), '', '未回答の方は回答をお願いします。', ...(names.length > 0 ? [names.map((name) => `${name}さん`).join('、')] : []), '', url].join('\n')
}

/** 出欠の催促を送る日。2日前に送る。送り直すのは、前日まで */
export const ATTENDANCE_REMINDER: ReminderDays = { first: 2, last: 1 }
