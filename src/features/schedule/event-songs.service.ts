// ライブの課題曲のユースケース（演奏した曲の一覧・担当に入る・曲の投票から足す）。
import { assertAdmin } from '@/lib/authorize'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import { instantToWallClock, isPastDay, startOfDay } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { eventForDay, groupPlayedSongs, isSameSong, joinPart, leavePart, mergeSongs, ownSongs, playerMatcher, renamePlayer } from './event-songs.logic'
import { changeEventSongs, findEventsFrom, findEventsWithSongs, findNextEventSongs, findSongsFrom, findSongsOf, saveEventSongs, type EventSongsTx } from './event-songs.repository'
import { loggedInstrument, songInstrument } from './schedule.logic'
import type { AddedSong, EventWithSongs, OwnSongs, PlayedSong, Song, SongRef } from './schedule.types'

const EVENT_NOT_FOUND = 'ライブが見つかりませんでした。ページを読み込み直してください'

/** これからのライブ（今日と、日時未定も含む） */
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

/** 渡したライブの課題曲（ライブの ID → 曲）。曲の無いライブは入らない */
export function listSongsOf(eventIds: string[]): Promise<Map<string, Song[]>> {
  return findSongsOf(eventIds)
}

/** 終わったライブで演奏した曲（今日のライブは含まない） */
export async function listPlayedSongs(now: Date): Promise<PlayedSong[]> {
  return groupPlayedSongs(await findEventsWithSongs(startOfDay(instantToWallClock(now))))
}

/**
 * 活動報告の動画に付けられる曲。もとの予定がライブなら、その課題曲。
 * 練習の報告と、もとの予定が無い報告では、その日からあとでいちばん近いライブの課題曲
 * @param day 活動した日（壁時計時刻）
 */
export async function getSongsForReport(eventId: string | null, day: Date): Promise<EventWithSongs | null> {
  const events = await findEventsWithSongs()
  return eventId ? (events.find(({ id, songs }) => id === eventId && songs.some((song) => song.title)) ?? null) : eventForDay(events, startOfDay(day))
}

/** その日からあとで、いちばん近いライブの課題曲（題名だけ） */
export async function listNextLiveSongs(day: Date): Promise<{ title: string }[]> {
  return (await findNextEventSongs(startOfDay(day))).flatMap(({ title }) => (title ? [{ title }] : []))
}

/** この名前の人が担当に入っている曲（新しいライブから）。だれが入れたかの記録は無いので、名前で見分ける */
export async function listOwnSongs(name: string | null): Promise<OwnSongs[]> {
  if (!name?.trim()) return []
  const isPlayer = playerMatcher([...(await listActiveMembers()).map((member) => member.name), name])
  return ownSongs(await findEventsWithSongs(), (player) => isPlayer(player, name))
}

/** 曲を担当した人の名前（曲ごと。同じ題名の曲が2つあれば、両方の人）。日時が未定になったライブの曲は、担当が分からないので空 */
export async function listPlayers(songs: { eventId: string | null; title: string }[]): Promise<{ title: string; players: string[] }[]> {
  const events = songs.length > 0 ? await findEventsWithSongs() : []
  return songs.map(({ eventId, title }) => {
    const same = events.find(({ id }) => id === eventId)?.songs.filter((song) => isSameSong(song.title, title)) ?? []
    return { title, players: same.flatMap(({ parts }) => parts.flatMap(({ player }) => (player.trim() ? [player.trim()] : []))) }
  })
}

/** これからのライブの、自分の担当を変える。だれが入れたかの記録は無いので、名前で見分ける */
async function changeOwnPart(actor: Actor, eventId: string, now: Date, change: (songs: Song[], player: string) => Song[]): Promise<void> {
  // 「名前未設定」どうしは見分けられない
  if (!actor.name?.trim()) throw new ValidationError('名前が未設定です。マイページで名前を入力してください')
  const found = await saveEventSongs(eventId, (songs, date) => {
    if (date && isPastDay(date, now)) throw new ValidationError('終わったライブの担当は、管理者がライブの編集画面で直します')
    return change(songs, displayName(actor))
  })
  if (!found) throw new NotFoundError(EVENT_NOT_FOUND)
}

/**
 * これからのライブの課題曲に、自分を担当として入れる。ほかの人の分は、管理者がライブの編集画面で直す
 * @param raw 一覧の楽器か、「その他」に書いた楽器の名前
 * @returns 保存した楽器（songInstrument が整えた値）
 */
export async function joinEventSong(actor: Actor, eventId: string, ref: SongRef, raw: unknown, now: Date): Promise<string> {
  const instrument = songInstrument(raw)
  await changeOwnPart(actor, eventId, now, (songs, player) => joinPart(songs, ref, instrument, player))
  log.info('schedule.song.join', { eventId, userId: actor.id, song: ref.index, instrument: loggedInstrument(instrument) })
  return instrument
}

/** 自分を担当から外す。楽器は、いまの選択肢に無い以前の値のこともある */
export async function leaveEventSong(actor: Actor, eventId: string, ref: SongRef, instrument: string, now: Date): Promise<void> {
  await changeOwnPart(actor, eventId, now, (songs, player) => leavePart(songs, ref, instrument, player))
  log.info('schedule.song.leave', { eventId, userId: actor.id, song: ref.index, instrument: loggedInstrument(instrument) })
}

/**
 * 名前を変えた本人の、これからのライブの担当を、新しい名前にする。終わったライブの担当は、管理者だけが直せるので変えない。
 * ほかの人の担当にも読める名前でないかは、呼ぶ側（名前の保存）が確かめる。ライブの更新時刻は変えない（管理者の編集を断らないため）
 * @returns 担当を変えたライブの数
 */
export async function renameOwnEventParts(tx: EventSongsTx, from: string, to: string, now: Date): Promise<number> {
  const rename = (songs: Song[]) => renamePlayer(songs, from, to)
  const events = (await findSongsFrom(tx, startOfDay(instantToWallClock(now)))).filter(({ songs }) => rename(songs))
  for (const { id } of events) await changeEventSongs(tx, id, rename, { keepsUpdatedAt: true })
  return events.length
}
