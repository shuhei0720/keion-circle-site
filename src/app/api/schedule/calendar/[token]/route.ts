import { NextResponse } from 'next/server'
import { apiError } from '@/lib/api'
import { getCalendarFeed } from '@/features/schedule/calendar.service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 予定全部を iCalendar の形で返す。カレンダーアプリが定期的に読みに来るので、ログインは求めない。
 * URL の中の長い乱数が鍵になる
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params
    return new NextResponse(await getCalendarFeed(token.replace(/\.ics$/, ''), new Date()), {
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
    })
  } catch (err) {
    return apiError('api.schedule.calendar', err)
  }
}
