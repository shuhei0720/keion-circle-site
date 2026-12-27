// 曲名から YouTube の動画を探す（課題曲と曲の候補の入力を楽にするための補助）。
import { withYouTube, youtubeState } from '@/features/youtube/youtube-connection.service'
import type { FoundVideo } from '@/features/youtube/youtube.types'
import { AppError, ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { YouTubeApiError, searchVideos } from '@/lib/youtube-api'

export type SongVideos =
  | { videos: FoundVideo[] }
  /** 探せなかったとき（鍵が無い・切れているなど）。YouTube の検索結果のページ */
  | { searchPage: string }

/** 1日に探せる回数（1人と、サイト全体）。YouTube の検索は、サイト全体で1日100回まで */
const SEARCHES_PER_DAY = { person: 50, site: 90 }
const LIMIT_REACHED = '動画を探せる1日の回数の上限に達しました。URL を貼ってください'
const QUOTA_REASONS = ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded']
const DAY_MS = 24 * 60 * 60 * 1000

/** 合いそうな順に5本まで。鍵は、探すためだけのもの（YOUTUBE_API_KEY）が無ければ、つないである部のチャンネルのものを使う */
export async function searchSongVideos(actor: Actor, query: unknown, now: Date): Promise<SongVideos> {
  const q = typeof query === 'string' ? query.trim().slice(0, 200) : ''
  if (!q) throw new ValidationError('曲名を入力してください')
  const apiKey = process.env.YOUTUBE_API_KEY
  const searchPage = `https://www.youtube.com/results?${new URLSearchParams({ search_query: q })}`
  if (!apiKey && (await youtubeState()) !== 'ready') return { searchPage }
  const limits = [
    { key: rateLimitKey('song-search', actor.id), limit: SEARCHES_PER_DAY.person },
    { key: rateLimitKey('song-search-site'), limit: SEARCHES_PER_DAY.site },
  ]
  if (!(await takeQuota(limits, DAY_MS, now))) throw new ValidationError(LIMIT_REACHED)

  /** YouTube の側の1日の枠を使い切っていたら null */
  const search = async (key: Parameters<typeof searchVideos>[1]) => {
    try {
      return await searchVideos(q, key)
    } catch (err) {
      if (!(err instanceof YouTubeApiError) || !(err.status === 429 || QUOTA_REASONS.includes(err.reason))) throw err
      log.warn('song.search.limit', { status: err.status, reason: err.reason })
      return null
    }
  }
  let found: Awaited<ReturnType<typeof search>>
  try {
    found = await (apiKey ? search({ apiKey }) : withYouTube((token) => search({ token })))
  } catch (err) {
    // 接続が切れていた・鍵の設定が違う・YouTube の不調。探すのは手でもできるので、行き止まりにしない
    if (!(err instanceof AppError)) log.error('song.search.failed', err)
    return { searchPage }
  }
  if (!found) throw new ValidationError(LIMIT_REACHED)
  return { videos: found.map(({ id, title, channel }) => ({ url: `https://www.youtube.com/watch?v=${id}`, title, channel })) }
}
