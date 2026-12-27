import { NextResponse } from 'next/server'
import { log } from '@/lib/logging/logger'
import { sendFeeReminders } from '@/features/fees/reminders.service'
import { sendPollReminders } from '@/features/polls/reminders.service'
import { sendAttendanceReminders } from '@/features/schedule/reminders.service'
import { sendSongPollReminders } from '@/features/songs/reminders.service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * 未回答の人と、払っていない人への、自動の催促（vercel.json の crons から、日本時間の18時台に呼ばれる）。
 * 合い言葉は使わない（/api/cron/backup と同じ）。だれが何度呼んでも、送るのは1日1回だけで、送ったかどうかも返さない
 */
export async function GET() {
  const now = new Date()
  let ok = true
  // 1つが失敗しても、ほかの催促は送る
  for (const send of [sendAttendanceReminders, sendPollReminders, sendSongPollReminders, sendFeeReminders]) {
    await send(now).catch((err) => {
      log.error('cron.reminders', err)
      ok = false
    })
  }
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: '処理できませんでした' }, { status: 500 })
}
