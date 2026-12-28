import type { NextRequest } from 'next/server'
import { apiError, apiUser } from '@/lib/api'
import { getThumbnailImage } from '@/features/posts/post-thumbnails.service'

export const runtime = 'nodejs'

/** サムネの画像（管理者）。写真を選び直す画面に出す */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, response } = await apiUser()
  if (!user) return response
  try {
    const image = await getThumbnailImage(user, (await params).id)
    // URL に中身の印（?v=）が付いているので、同じ URL の中身は変わらない
    return new Response(image, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } })
  } catch (err) {
    return apiError('api.youtube.thumbnail', err)
  }
}
