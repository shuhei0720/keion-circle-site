// 自動の催促（メールと通知）を、1日1回・1つのものに1回だけ送る手順。何を催促するかは、それぞれの機能が決める。
import { isPreviewSite } from '@/lib/deployment'
import { log } from '@/lib/logging/logger'
import { sendNotice, type Notice, type Recipient } from '@/lib/notifications'
import { claimOnce, claimedKeys, clearRateLimit } from '@/lib/rate-limit'
import { isReminderHour, type ReminderDays } from '@/lib/reminder-time'
import { addDays, dayKey, instantToWallClock, startOfDay } from '@/lib/wallclock'

export type Reminder = {
  /** 2回送らないための印。日付も入れる（日を変えたものは、新しい日の前にもう一度送る） */
  mark: string
  recipients: Recipient[]
  notice: Notice
}

/** 1つの種類で、1日に催促する数。日程調整はメンバーならだれでも作れるので、たくさん作られても、1日に送れるメールの数を使い切らないようにする */
const REMINDERS_PER_DAY = 5

/** 催促を送る日に当たる日付の範囲（before は含まない） */
export function reminderRange({ first, last }: ReminderDays, now: Date): { from: Date; before: Date } {
  const today = startOfDay(instantToWallClock(now))
  return { from: addDays(today, last), before: addDays(today, first + 1) }
}

/**
 * 催促を送る。だれでも呼べる受け口から動くので、何度呼ばれてもメールが増えないように、
 * 「その日の1回目か」と「それに送ったか」の印を、送る前に付ける
 * @param name 催促の種類。印の名前に使う
 * @param collect 今日の催促を集める。その日の1回目だけ呼ばれる
 */
export async function sendDailyReminders(name: string, now: Date, collect: () => Promise<Reminder[]>): Promise<void> {
  if (isPreviewSite() || !isReminderHour(now)) return
  const run = `${name}-run:${dayKey(instantToWallClock(now))}`
  if (!(await claimOnce(run, now))) return

  let failed = 0
  try {
    // 送り終えたものと、送る人のいないものは、数に入れない
    const collected = (await collect()).filter(({ recipients }) => recipients.length > 0)
    const done = await claimedKeys(collected.map(({ mark }) => `${name}:${mark}`))
    const reminders = collected.filter(({ mark }) => !done.has(`${name}:${mark}`))
    if (reminders.length > REMINDERS_PER_DAY) log.warn('reminder.skip', { name, skipped: reminders.length - REMINDERS_PER_DAY })
    for (const reminder of reminders.slice(0, REMINDERS_PER_DAY)) failed += await sendOnce(`${name}:${reminder.mark}`, reminder, now)
  } catch (err) {
    // 途中で止まったら、同じ日のうちにもう一度動かせるようにする。送り終えたものには印があるので、2通にはならない
    await clearRateLimit([run])
    throw err
  }
  // 送れなかったことが、Vercel の一覧に「失敗」と出るようにする
  if (failed > 0) throw new Error(`催促を ${failed} 人に送れませんでした`)
}

/** @returns 送れなかった数 */
async function sendOnce(mark: string, { recipients, notice }: Reminder, now: Date): Promise<number> {
  if (!(await claimOnce(mark, now))) return 0
  const markOf = ({ id }: Recipient) => `${mark}:${id}`
  const reached = await claimedKeys(recipients.map(markOf))
  const waiting = recipients.filter((person) => !reached.has(markOf(person)))
  const { sent, failed } = await sendNotice(waiting, notice)
  if (sent > 0 && failed.length === 0) return 0
  // 届かなかった人にだけ、次の日にやり直す。届いた人には印を付けて、2回送らない
  for (const person of waiting) if (sent > 0 && !failed.includes(person.id)) await claimOnce(markOf(person), now)
  await clearRateLimit([mark])
  return failed.length
}
