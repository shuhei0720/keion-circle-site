// 出欠が未回答の人への、自動の催促メール。毎日の定時実行（/api/cron/reminders）から呼ばれる。
import { isPreviewSite } from '@/lib/deployment'
import { sendNotice } from '@/lib/notifications'
import { claimOnce, clearRateLimit } from '@/lib/rate-limit'
import { addDays, dayKey, instantToWallClock, startOfDay } from '@/lib/wallclock'
import { listNotificationRecipients } from '@/features/members/members.service'
import { headlineText, isReminderHour, needsReminder, REMIND_DAYS_BEFORE } from './notices.logic'
import { schedulePath } from './schedule.logic'
import { findScheduleAnswers } from './schedule.repository'

/**
 * もうすぐの予定の催促を送る。だれでも呼べる受け口から動くので、何度呼ばれてもメールが増えないように、
 * 「その日の1回目か」と「その予定に送ったか」の印を、送る前に付ける
 */
export async function sendAttendanceReminders(now: Date): Promise<void> {
  if (isPreviewSite() || !isReminderHour(now)) return
  const today = startOfDay(instantToWallClock(now))
  const run = `attendance-reminder-run:${dayKey(today)}`
  if (!(await claimOnce(run, now))) return

  let failed: number
  try {
    failed = await remindAll(today, now)
  } catch (err) {
    // 途中で止まったら、同じ日のうちにもう一度動かせるようにする。送り終えた予定には印があるので、2通にはならない
    await clearRateLimit([run])
    throw err
  }
  // 送れなかったことが、Vercel の一覧に「失敗」と出るようにする
  if (failed > 0) throw new Error(`催促のメールを ${failed} 通送れませんでした`)
}

/** @returns 送れなかった数 */
async function remindAll(today: Date, now: Date): Promise<number> {
  const coming = await findScheduleAnswers({ from: addDays(today, 1), before: addDays(today, REMIND_DAYS_BEFORE + 1) })
  const targets = coming.filter((schedule) => needsReminder(schedule, now))
  if (targets.length === 0) return 0
  const members = await listNotificationRecipients()

  let failed = 0
  for (const schedule of targets) {
    const answered = new Set(schedule.answeredUserIds)
    const waiting = members.filter((member) => !answered.has(member.id))
    if (waiting.length === 0) continue
    // 日付も印に入れる（日を変えた予定は、新しい日の前にもう一度送る）
    const mark = `attendance-reminder:${schedule.kind}:${schedule.id}:${dayKey(schedule.date!)}`
    if (!(await claimOnce(mark, now))) continue
    const result = await sendNotice(waiting, {
      subject: `【BOLD軽音】出欠が未回答です「${schedule.title}」`,
      lines: ['出欠が未回答です。', headlineText(schedule)],
      linkLabel: '出欠を回答する',
      path: schedulePath(schedule.kind, schedule.id),
    })
    // 1通も送れなかったときだけ、次の日にやり直す（一部でも届いていたら、同じ人に2通目を送らない）
    if (result.sent === 0) await clearRateLimit([mark])
    failed += result.failed
  }
  return failed
}
