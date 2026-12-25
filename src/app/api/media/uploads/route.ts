import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { abortVideoUpload, completeVideoUpload, signVideoParts, startVideoUpload } from '@/features/media/media.service'

export const runtime = 'nodejs'

/** 動画の小分けアップロード（開始・送信用 URL の発行・完了・中止）。管理者だけが使える */
export async function POST(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    switch (body?.action) {
      case 'create':
        return NextResponse.json(await startVideoUpload(user, body.fileName))
      case 'sign':
        return NextResponse.json({ urls: await signVideoParts(user, body.key, body.uploadId, body.partNumbers) })
      case 'complete': {
        const poster = typeof body.poster === 'string' && body.poster.length < 600_000 ? new Uint8Array(Buffer.from(body.poster, 'base64')) : null
        const meta = { width: body.width, height: body.height, duration: body.duration }
        return NextResponse.json(await completeVideoUpload(user, body.key, body.uploadId, meta, poster))
      }
      case 'abort':
        await abortVideoUpload(user, body.key, body.uploadId)
        return NextResponse.json({ ok: true })
      default:
        return NextResponse.json({ error: '依頼の内容が正しくありません' }, { status: 400 })
    }
  } catch (err) {
    return apiError('api.media.uploads', err)
  }
}
