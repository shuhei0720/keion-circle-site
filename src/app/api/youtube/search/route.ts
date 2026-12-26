import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { searchSongVideo } from '@/features/schedule/song-search.service'

export const runtime = 'nodejs'

/** 曲名から YouTube の動画を探す（管理者が課題曲を入力するときに使う） */
export async function GET(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const result = await searchSongVideo(user, request.nextUrl.searchParams.get('q'))
    if (!result) return NextResponse.json({ error: '動画が見つかりませんでした' }, { status: 404 })
    return NextResponse.json(result)
  } catch (err) {
    return apiError('api.youtube.search', err)
  }
}
