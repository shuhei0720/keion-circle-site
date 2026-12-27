// 曲名から YouTube の動画を探す（課題曲と曲の候補の入力を楽にするための補助）。
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'

type SongVideo = {
  url: string
  /** 動画そのものではなく、検索結果のページの URL のとき true（API キーが無い環境） */
  isSearchUrl: boolean
}

/** 1日に探せる回数（1人と、サイト全体）。YouTube の検索は1日100回ほどしか使えず、動画のアップロードと枠を分け合うこともある */
const SEARCHES_PER_DAY = { person: 30, site: 60 }
const LIMIT_REACHED = '動画を探せる1日の回数の上限に達しました。URL を貼ってください'
const DAY_MS = 24 * 60 * 60 * 1000

export async function searchSongVideo(actor: Actor, query: unknown, now: Date): Promise<SongVideo | null> {
  const q = typeof query === 'string' ? query.trim().slice(0, 100) : ''
  if (!q) throw new ValidationError('曲名を入力してください')
  const apiKey = process.env.YOUTUBE_API_KEY
  if (!apiKey) return { url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, isSearchUrl: true }
  const limits = [
    { key: rateLimitKey('song-search', actor.id), limit: SEARCHES_PER_DAY.person },
    { key: rateLimitKey('song-search-site'), limit: SEARCHES_PER_DAY.site },
  ]
  if (!(await takeQuota(limits, DAY_MS, now))) throw new ValidationError(LIMIT_REACHED)

  const params = new URLSearchParams({ part: 'snippet', q, type: 'video', maxResults: '1' })
  const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`, { headers: { 'X-Goog-Api-Key': apiKey }, signal: AbortSignal.timeout(8000) })
  // 403 は、YouTube の側の1日の枠を使い切ったとき
  if (response.status === 403 || response.status === 429) {
    log.warn('song.search.limit', { status: response.status })
    throw new ValidationError(LIMIT_REACHED)
  }
  if (!response.ok) throw new Error(`YouTube の検索に失敗しました（HTTP ${response.status}）`)
  const data = (await response.json()) as { items?: { id?: { videoId?: string } }[] }
  const videoId = data.items?.[0]?.id?.videoId
  return videoId && /^[\w-]{6,20}$/.test(videoId) ? { url: `https://www.youtube.com/watch?v=${videoId}`, isSearchUrl: false } : null
}
