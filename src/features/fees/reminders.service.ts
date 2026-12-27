// まだ払っていない人への、期限の前の自動の催促メール。毎日の定時実行（/api/cron/reminders）から呼ばれる。
import { DEADLINE_REMINDER, isReminderDay } from '@/lib/reminder-time'
import { reminderRange, sendDailyReminders } from '@/lib/reminders'
import { dayKey, formatWallClock } from '@/lib/wallclock'
import { listNotificationRecipients } from '@/features/members/members.service'
import { feeHeadline, feeRecipients } from './fees.logic'
import { findCollectionsDue } from './fees.repository'

/** 期限が近い集金の催促を送る。渡すお金では送らない（受け取る側が急ぐものではないため） */
export function sendFeeReminders(now: Date): Promise<void> {
  return sendDailyReminders('fee-reminder', now, async () => {
    const sheets = (await findCollectionsDue(reminderRange(DEADLINE_REMINDER, now))).filter((sheet) => isReminderDay({ date: sheet.deadline, createdAt: sheet.createdAt }, DEADLINE_REMINDER, now))
    if (sheets.length === 0) return []
    const members = await listNotificationRecipients()
    return sheets.map((sheet) => ({
      mark: `${sheet.id}:${dayKey(sheet.deadline)}`,
      recipients: feeRecipients(members, sheet.entries.filter((entry) => !entry.settledAt), (amount) => ['未払いです。', feeHeadline(sheet, amount)]),
      notice: {
        subject: `【BOLD軽音】支払いの期限は${formatWallClock(sheet.deadline, 'shortDate')}です「${sheet.title}」`,
        lines: [],
        linkLabel: '表を見る',
        path: `/fees/${sheet.id}`,
      },
    }))
  })
}
