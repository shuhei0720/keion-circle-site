// スタジオの予約サイトから、1日分の空きを読む。店の予約ページが使っているのと同じ聞き方で、ログインも予約もしない。
import { unstable_cache } from 'next/cache'
import { log } from '@/lib/logging/logger'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { addDays, dayKey, daysUntil, parseWallClock } from '@/lib/wallclock'
import { parse246Table, parseStudiolPage, parseStudiolSlots } from './openings.logic'
import { findStudio } from './studios.logic'
import type { Opening, Studio, StudioSite } from './studios.types'

/** 読んだ空きを使い回す時間。だれが開いても、この間は読み直さない */
const KEEP_MS = 10 * 60 * 1000
const TIMEOUT_MS = 8000
/** 1日に調べられる件数。使い回した分も数える */
const PER_DAY = { person: 300, site: 3000 }
const DAY_MS = 24 * 60 * 60 * 1000
/** どちらのサイトも、1年先の予約は受け付けていない */
const MAX_DAYS_AHEAD = 365

/** 開発・テストの代役（scripts/dev-storage.js）。間違って本番に設定しても、この端末以外は指せない */
function siteUrl(site: StudioSite): string {
  const dev = process.env.STUDIO_DEV_ENDPOINT
  if (dev && ['localhost', '127.0.0.1'].includes(new URL(dev).hostname)) return `${dev}/${site}`
  return site === '246' ? 'https://www.studio246.net' : 'https://studi-ol.com'
}

async function read(url: string, init?: RequestInit): Promise<Response> {
  // 予約サイトの外へ回されたら、追わない
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store', redirect: 'error' })
  if (!response.ok) throw new Error(`status ${response.status}`)
  return response
}

/** 店のページで受け取った Cookie を付けて、空きを聞く */
const ask = (url: string, page: Response, form: Record<string, string>) =>
  read(url, {
    method: 'POST',
    headers: { cookie: page.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; '), 'x-requested-with': 'XMLHttpRequest' },
    body: new URLSearchParams(form),
  })

async function readStudiol(studio: Studio, day: string): Promise<Opening[]> {
  const page = await read(`${siteUrl('studiol')}/shop/${studio.no}`)
  const { token, timings } = parseStudiolPage(await page.text(), studio.skipRooms)
  const next = dayKey(addDays(parseWallClock(`${day}T00:00`)!, 1))
  const slots = await ask(`${siteUrl('studiol')}/get_schedule_shop`, page, { _token: token, shop_id: studio.no, start: `${day} 00:00:00`, end: `${next} 06:00:00` })
  return parseStudiolSlots(await slots.json(), day, timings)
}

async function read246(studio: Studio, day: string): Promise<Opening[]> {
  const page = await read(`${siteUrl('246')}/reserve/?si=${studio.no}&ymd=${day}`)
  await page.text()
  const table = await ask(`${siteUrl('246')}/reserve/ajax/ajax_timeline_sp_contents.php`, page, { si: studio.no, date: day })
  return parse246Table(await table.text(), day)
}

/** 時間の区切りを覚える名前に入れる。期限で消す形だと、期限のあとの1回目に古い空きが出る */
const readOnce = (studio: Studio, day: string, now: Date) =>
  unstable_cache(() => (studio.site === '246' ? read246(studio, day) : readStudiol(studio, day)), ['studio-openings', studio.id, day, String(Math.floor(now.getTime() / KEEP_MS))], { revalidate: KEEP_MS / 1000 })()

/**
 * その日の空き。読めないとき（先方の不調・作りの変更・使いすぎ）は、記録だけ残して null を返す。
 * 電話と予約ページは使えるので、画面は止めない
 */
export async function listOpenings(actor: Actor, studioId: unknown, day: unknown, now: Date): Promise<Opening[] | null> {
  const studio = findStudio(studioId)
  const date = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? parseWallClock(`${day}T00:00`) : null
  if (!studio || !date) return null
  const ahead = daysUntil(date, now)
  if (ahead < 0 || ahead > MAX_DAYS_AHEAD) return null
  const limits = [
    { key: rateLimitKey('studio-openings', actor.id), limit: PER_DAY.person },
    { key: rateLimitKey('studio-openings-site'), limit: PER_DAY.site },
  ]
  if (!(await takeQuota(limits, DAY_MS, now))) {
    log.warn('studio.openings.limit', { userId: actor.id })
    return null
  }
  try {
    return await readOnce(studio, dayKey(date), now)
  } catch (err) {
    log.warn('studio.openings.failed', { studioId: studio.id, reason: err instanceof Error ? err.message : 'unknown' })
    return null
  }
}
