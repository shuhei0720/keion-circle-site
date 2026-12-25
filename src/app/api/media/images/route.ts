import { NextResponse, type NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { storeImage } from '@/features/media/media.service'

export const runtime = 'nodejs'

/** 写真を1枚保存して、公開 URL を返す（端末で縮小した写真を受け取る） */
export async function POST(request: NextRequest) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const form = await request.formData()
    const file = form.get('file')
    if (!(file instanceof Blob)) return NextResponse.json({ error: '写真を選んでください' }, { status: 400 })
    return NextResponse.json(await storeImage(user, form.get('purpose'), new Uint8Array(await file.arrayBuffer())))
  } catch (err) {
    return apiError('api.media.images', err)
  }
}
