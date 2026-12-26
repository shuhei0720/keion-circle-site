import { timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { siteBaseUrl } from '@/lib/notifications'
import { OAUTH_STATE_COOKIE, type ConnectResult } from '@/features/youtube/youtube.logic'
import { finishConnection } from '@/features/youtube/youtube-connection.service'

export const runtime = 'nodejs'

function sameText(a: string | undefined, b: string | null): boolean {
  if (!a || !b) return false
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Google の許可の画面から戻ってくる受け口（サイト管理者） */
export async function GET(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  const back = (result: ConnectResult) => {
    const redirect = NextResponse.redirect(`${siteBaseUrl()}/posts/videos?youtube=${result}`)
    redirect.cookies.set(OAUTH_STATE_COOKIE, '', { path: '/api/youtube', maxAge: 0 })
    return redirect
  }
  try {
    const params = request.nextUrl.searchParams
    // 自分で始めた操作の続きかを確かめる（よそのサイトから、別のチャンネルをつながせない）
    if (!sameText(request.cookies.get(OAUTH_STATE_COOKIE)?.value, params.get('state'))) return back('expired')
    const code = params.get('code')
    return back(code ? await finishConnection(user, code, new Date()) : 'denied')
  } catch (err) {
    return apiError('api.youtube.callback', err)
  }
}
