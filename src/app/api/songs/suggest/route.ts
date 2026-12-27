import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { suggestSongs } from '@/features/schedule/song-suggest.service'

export const runtime = 'nodejs'

/** 打っている途中の曲名から、曲の候補を探す */
export async function GET(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    return NextResponse.json({ songs: await suggestSongs(user, request.nextUrl.searchParams.get('q'), new Date(), request.signal) })
  } catch (err) {
    return apiError('api.songs.suggest', err)
  }
}
