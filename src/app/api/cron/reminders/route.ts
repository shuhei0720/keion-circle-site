import { NextResponse } from 'next/server'
import { log } from '@/lib/logging/logger'
import { sendAttendanceReminders } from '@/features/schedule/reminders.service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * 出欠が未回答の人への、自動の催促（vercel.json の crons から、日本時間の18時台に呼ばれる）。
 * 合い言葉は使わない（/api/cron/backup と同じ）。だれが何度呼んでも、送るのは1日1回だけで、送ったかどうかも返さない
 */
export async function GET() {
  try {
    await sendAttendanceReminders(new Date())
    return NextResponse.json({ ok: true })
  } catch (err) {
    log.error('cron.reminders', err)
    return NextResponse.json({ error: '処理できませんでした' }, { status: 500 })
  }
}
