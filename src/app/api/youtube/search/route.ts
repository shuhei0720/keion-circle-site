import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { searchSongVideos } from '@/features/schedule/song-search.service'

export const runtime = 'nodejs'

/** 曲名から YouTube の動画を探す（課題曲と、曲の候補を入力するときに使う） */
export async function GET(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    return NextResponse.json(await searchSongVideos(user, request.nextUrl.searchParams.get('q'), new Date()))
  } catch (err) {
    return apiError('api.youtube.search', err)
  }
}
