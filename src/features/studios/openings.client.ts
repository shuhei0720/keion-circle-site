// 空きを聞く（画面側）。
import type { Opening } from './studios.types'

/** 聞けなかったときは null（電話と予約ページは使えるので、画面は止めない） */
export async function fetchOpenings(studioId: string, day: string): Promise<Opening[] | null> {
  try {
    const response = await fetch(`/api/studios/openings?${new URLSearchParams({ studio: studioId, day })}`)
    if (!response.ok) return null
    return ((await response.json()) as { openings: Opening[] | null }).openings
  } catch {
    return null
  }
}
