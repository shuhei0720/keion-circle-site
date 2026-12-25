import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { getVideoDownloadUrl } from '@/features/media/media.service'

export const runtime = 'nodejs'

/** 管理者が動画を保存するための受け口。短時間だけ有効な URL へ転送する */
export async function GET(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    return NextResponse.redirect(await getVideoDownloadUrl(user, request.nextUrl.searchParams.get('url')))
  } catch (err) {
    return apiError('api.media.download', err)
  }
}
