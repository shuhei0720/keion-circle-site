// 自動の催促メールを、いつ送るかの判断。送る処理は reminders.ts。
import { daysUntil, instantToWallClock, isPastDay } from '@/lib/wallclock'

/**
 * 催促を送る日。first 日前に送る。送れなかったときと、登録が遅かったときは、last 日前まで送り直す
 */
export type ReminderDays = { first: number; last: number }

/** 日程調整と曲の投票の締切。前日に送る。送り直すのは、締切の日まで */
export const DEADLINE_REMINDER: ReminderDays = { first: 1, last: 0 }

/** 「締切の前日にメールが届く」と画面に書いてよいか。前日になったら出さない（もう送ったか、まだかが分かれるため） */
export function remindsBeforeDeadline(deadline: Date | null, now: Date): boolean {
  return deadline !== null && daysUntil(deadline, now) > DEADLINE_REMINDER.first
}

/** 催促を送る日か。登録した日には送らない（登録のお知らせが届いたばかりのため） */
export function isReminderDay({ date, createdAt }: { date: Date | null; createdAt: Date }, { first, last }: ReminderDays, now: Date): boolean {
  if (!date) return false
  const days = daysUntil(date, now)
  return days >= last && days <= first && isPastDay(instantToWallClock(createdAt), now)
}

/** 自動の催促を送ってよい時間帯か（日本時間の18時から20時台）。受け口はだれでも呼べるので、夜中や昼に届かないように、ここで止める */
export function isReminderHour(now: Date): boolean {
  const hour = instantToWallClock(now).getUTCHours()
  return hour >= 18 && hour < 21
}
