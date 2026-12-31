import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { addVideoPhotos } from '@/features/posts/post-thumbnails.service'
import { movePostVideo } from '@/features/posts/post-video-move.service'
import { checkYouTubeUpload, registerYouTubeVideo, startYouTubeUpload } from '@/features/youtube/youtube.service'

export const runtime = 'nodejs'
/** 保存先の動画を移すときは、1回の依頼で8秒ほど送り続ける。最後のひとかたまりが遅くても、終わるまで待つ */
export const maxDuration = 120

/** YouTube へ動画を上げるときの受け口（始める・続きの確認・記録・サムネ用の写真・保存先の動画を移す）。ブラウザから動画のデータは受け取らない。管理者だけが使える */
export async function POST(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    switch (body?.action) {
      case 'start':
        // 開いているサイトの住所を YouTube に伝える。違っていると、ブラウザから送れない
        return NextResponse.json(await startYouTubeUpload(user, { name: body.name, size: body.size, type: body.type, seconds: body.seconds }, request.headers.get('origin') ?? request.nextUrl.origin))
      case 'check':
        return NextResponse.json(await checkYouTubeUpload(user, body.uploadUrl, body.size))
      case 'register':
        return NextResponse.json(await registerYouTubeVideo(user, body.videoId, new Date()))
      case 'photos':
        return NextResponse.json(await addVideoPhotos(user, body, new Date()))
      case 'move':
        return NextResponse.json(await movePostVideo(user, body.url, body.uploadUrl))
      default:
        return NextResponse.json({ error: '依頼の内容が正しくありません' }, { status: 400 })
    }
  } catch (err) {
    return apiError('api.youtube.uploads', err)
  }
}
