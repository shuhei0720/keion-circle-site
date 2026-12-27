// イベントの課題曲を、ほかの機能（曲の投票）から扱うユースケース。
import { assertAdmin } from '@/lib/authorize'
import { NotFoundError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { instantToWallClock, startOfDay } from '@/lib/wallclock'
import { mergeSongs } from './event-songs.logic'
import { changeEventSongs, findEventsFrom, type EventSongsTx } from './event-songs.repository'
import type { AddedSong } from './schedule.types'

/** これからのイベント（今日と、日時未定も含む） */
export function listUpcomingEvents(now: Date) {
  return findEventsFrom(startOfDay(instantToWallClock(now)))
}

/**
 * 課題曲を、いまある課題曲のうしろに足す。もうある曲には、無かった動画と担当だけを足す。
 * @param tx 呼ぶ側（曲の投票）の更新と、同じトランザクションで行うため
 */
export async function addSongsToEvent(actor: Actor, tx: EventSongsTx, eventId: string, added: AddedSong[]): Promise<void> {
  assertAdmin(actor)
  const found = await changeEventSongs(tx, eventId, (songs) => {
    const merged = mergeSongs(songs, added)
    return JSON.stringify(merged) === JSON.stringify(songs) ? null : merged
  })
  if (!found) throw new NotFoundError('イベントが見つかりませんでした。ページを読み込み直してください')
}
