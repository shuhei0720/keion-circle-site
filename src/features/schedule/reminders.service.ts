// 出欠が未回答の人への、自動の催促メール。毎日の定時実行（/api/cron/reminders）から呼ばれる。
import { isReminderDay } from '@/lib/reminder-time'
import { reminderRange, sendDailyReminders } from '@/lib/reminders'
import { dayKey } from '@/lib/wallclock'
import { listNotificationRecipients } from '@/features/members/members.service'
import { ATTENDANCE_REMINDER, headlineText } from './notices.logic'
import { schedulePath } from './schedule.logic'
import { findScheduleAnswers } from './schedule.repository'

/** もうすぐの予定の催促を送る */
export function sendAttendanceReminders(now: Date): Promise<void> {
  return sendDailyReminders('attendance-reminder', now, async () => {
    const coming = await findScheduleAnswers(reminderRange(ATTENDANCE_REMINDER, now))
    const targets = coming.filter((schedule) => isReminderDay(schedule, ATTENDANCE_REMINDER, now))
    if (targets.length === 0) return []
    const members = await listNotificationRecipients()
    return targets.map((schedule) => {
      const answered = new Set(schedule.answeredUserIds)
      return {
        mark: `${schedule.kind}:${schedule.id}:${dayKey(schedule.date!)}`,
        recipients: members.filter((member) => !answered.has(member.id)),
        notice: {
          subject: `【BOLD軽音】出欠が未回答です「${schedule.title}」`,
          lines: ['出欠が未回答です。', headlineText(schedule)],
          linkLabel: '出欠を回答する',
          path: schedulePath(schedule.kind, schedule.id),
        },
      }
    })
  })
}
