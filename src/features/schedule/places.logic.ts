// 前に使った場所を、選べる形にする（純粋関数）。
import { carriedMapUrl } from './schedule.logic'
import type { PastPlace } from './schedule.types'

const MAX_PLACES = 6

/** 同じ場所を1つにまとめ、新しく使った順に返す。地図の URL は、手で入れたものだけを写す */
export function recentPlaces(used: { location: string | null; locationUrl: string | null }[]): PastPlace[] {
  const places = new Map<string, PastPlace>()
  for (const place of used) {
    const name = place.location?.trim()
    if (!name) continue
    const known = places.get(name)
    if (known) known.url ||= carriedMapUrl(place)
    else places.set(name, { name, url: carriedMapUrl(place) })
  }
  return [...places.values()].slice(0, MAX_PLACES)
}
