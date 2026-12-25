import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { getScheduleIcs } from '@/features/schedule/schedule.service'

export const runtime = 'nodejs'

/** 予定をカレンダーアプリに取り込むためのファイル（.ics）を返す */
export async function GET(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const params = request.nextUrl.searchParams
    const ics = await getScheduleIcs(user, params.get('kind'), params.get('id') ?? '')
    return new NextResponse(ics, {
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="bold-keion.ics"', 'Cache-Control': 'private, no-store' },
    })
  } catch (err) {
    return apiError('api.schedule.ics', err)
  }
}
