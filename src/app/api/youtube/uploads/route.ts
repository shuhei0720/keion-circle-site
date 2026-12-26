import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { checkYouTubeUpload, registerYouTubeVideo, startYouTubeUpload } from '@/features/youtube/youtube.service'

export const runtime = 'nodejs'

/** YouTube へ動画を上げるときの受け口（始める・続きの確認・記録）。動画のデータは通らない。管理者だけが使える */
export async function POST(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    switch (body?.action) {
      case 'start':
        // 開いているサイトの住所を YouTube に伝える。違っていると、ブラウザから送れない
        return NextResponse.json(await startYouTubeUpload(user, { name: body.name, size: body.size, type: body.type }, request.headers.get('origin') ?? request.nextUrl.origin))
      case 'check':
        return NextResponse.json(await checkYouTubeUpload(user, body.uploadUrl, body.size))
      case 'register':
        return NextResponse.json(await registerYouTubeVideo(user, body.videoId))
      default:
        return NextResponse.json({ error: '依頼の内容が正しくありません' }, { status: 400 })
    }
  } catch (err) {
    return apiError('api.youtube.uploads', err)
  }
}
