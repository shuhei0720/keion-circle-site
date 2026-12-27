// イベントの課題曲のユースケース（演奏した曲の一覧・担当に入る・曲の投票から足す）。
import { assertAdmin } from '@/lib/authorize'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import { instantToWallClock, isPastDay, startOfDay } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import { groupPlayedSongs, joinPart, leavePart, mergeSongs } from './event-songs.logic'
import { changeEventSongs, findEventsFrom, findEventsWithSongsBefore, saveEventSongs, type EventSongsTx } from './event-songs.repository'
import { isSongInstrument } from './schedule.logic'
import type { AddedSong, PlayedSong, Song, SongRef } from './schedule.types'

const EVENT_NOT_FOUND = 'イベントが見つかりませんでした。ページを読み込み直してください'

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
  if (!found) throw new NotFoundError(EVENT_NOT_FOUND)
}

/** 終わったイベントで演奏した曲（今日のイベントは含まない） */
export async function listPlayedSongs(now: Date): Promise<PlayedSong[]> {
  return groupPlayedSongs(await findEventsWithSongsBefore(startOfDay(instantToWallClock(now))))
}

/** これからのイベントの、自分の担当を変える。だれが入れたかの記録は無いので、名前で見分ける */
async function changeOwnPart(actor: Actor, eventId: string, now: Date, change: (songs: Song[], player: string) => Song[]): Promise<void> {
  // 「名前未設定」どうしは見分けられない
  if (!actor.name?.trim()) throw new ValidationError('名前が未設定です。マイページで名前を入力してください')
  const found = await saveEventSongs(eventId, (songs, date) => {
    if (date && isPastDay(date, now)) throw new ValidationError('終わったイベントの担当は、管理者がイベントの編集画面で直します')
    return change(songs, displayName(actor))
  })
  if (!found) throw new NotFoundError(EVENT_NOT_FOUND)
}

/** これからのイベントの課題曲に、自分を担当として入れる。ほかの人の分は、管理者がイベントの編集画面で直す */
export async function joinEventSong(actor: Actor, eventId: string, ref: SongRef, instrument: unknown, now: Date): Promise<void> {
  if (!isSongInstrument(instrument)) throw new ValidationError('楽器を選んでください')
  await changeOwnPart(actor, eventId, now, (songs, player) => joinPart(songs, ref, instrument, player))
  log.info('schedule.song.join', { eventId, userId: actor.id, song: ref.index, instrument })
}

/** 自分を担当から外す。楽器は、いまの選択肢に無い以前の値のこともある */
export async function leaveEventSong(actor: Actor, eventId: string, ref: SongRef, instrument: string, now: Date): Promise<void> {
  await changeOwnPart(actor, eventId, now, (songs, player) => leavePart(songs, ref, instrument, player))
  log.info('schedule.song.leave', { eventId, userId: actor.id, song: ref.index, instrument })
}
