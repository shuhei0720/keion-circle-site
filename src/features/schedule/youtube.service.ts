// 曲名から YouTube の動画を探す（課題曲の入力を楽にするための補助）。
import { ValidationError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import type { Actor } from '@/lib/session'

export type YouTubeSearchResult = {
  url: string
  /** 動画そのものではなく、検索結果のページの URL のとき true（API キーが無い環境） */
  isSearchUrl: boolean
}

export async function searchYouTube(actor: Actor, query: unknown): Promise<YouTubeSearchResult | null> {
  assertAdmin(actor)
  const q = typeof query === 'string' ? query.trim().slice(0, 100) : ''
  if (!q) throw new ValidationError('曲名を入力してください')
  const apiKey = process.env.YOUTUBE_API_KEY
  if (!apiKey) return { url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, isSearchUrl: true }

  const params = new URLSearchParams({ part: 'snippet', q, type: 'video', maxResults: '1', key: apiKey })
  const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`, { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error(`YouTube の検索に失敗しました（HTTP ${response.status}）`)
  const data = (await response.json()) as { items?: { id?: { videoId?: string } }[] }
  const videoId = data.items?.[0]?.id?.videoId
  return videoId && /^[\w-]{6,20}$/.test(videoId) ? { url: `https://www.youtube.com/watch?v=${videoId}`, isSearchUrl: false } : null
}
