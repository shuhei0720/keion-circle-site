// 曲名の途中までの言葉から、曲の候補を探す（Apple の曲の検索。鍵は要らない）。
import { log } from '@/lib/logging/logger'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { pickSuggestions, type SongSuggestion } from './song-suggest.logic'

const DAY_SECONDS = 24 * 60 * 60
const PER_DAY = 500
const TIMEOUT_MS = 4000
const MAX_QUERY = 60
/** 混んでいると断られる（403）ことがあるので、間をおいて聞き直す。それぞれの前に待つ時間 */
const WAITS_MS = [0, 500, 1200]

/** 開発・テストの代役（scripts/dev-storage.js）。間違って本番に設定しても、この端末以外は指せない */
function endpoint(): string {
  const dev = process.env.MUSIC_DEV_ENDPOINT
  return dev && ['localhost', '127.0.0.1'].includes(new URL(dev).hostname) ? dev : 'https://itunes.apple.com'
}

/**
 * 候補は、入力を楽にするための補助。出せないとき（上限・先方の不調）は、記録だけ残して空を返す。
 * 手で入力できるので、画面では知らせない
 * @param signal 続きを打って要らなくなったら、聞き直すのをやめる
 */
export async function suggestSongs(actor: Actor, query: unknown, now: Date, signal?: AbortSignal): Promise<SongSuggestion[]> {
  const term = typeof query === 'string' ? query.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY) : ''
  if (term.length < 2) return []
  if (!(await takeQuota([{ key: rateLimitKey('song-suggest', actor.id), limit: PER_DAY }], DAY_SECONDS * 1000, now))) return []
  // まとめたり除いたりするので、出す数より多めにもらう
  const url = `${endpoint()}/search?${new URLSearchParams({ term, country: 'JP', lang: 'ja_jp', media: 'music', entity: 'song', limit: '30' })}`
  let status = 0
  for (const ms of WAITS_MS) {
    await new Promise((resolve) => setTimeout(resolve, ms))
    if (signal?.aborted) return []
    try {
      // 同じ言葉の答えは、1日使い回す（保存されるのは、うまくいった答えだけ）
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), next: { revalidate: DAY_SECONDS } })
      status = response.status
      if (response.ok) return pickSuggestions(((await response.json()) as { results?: unknown } | null)?.results)
    } catch (err) {
      log.warn('song.suggest.failed', { reason: err instanceof Error ? err.name : 'unknown' })
      return []
    }
  }
  log.warn('song.suggest.refused', { status })
  return []
}
