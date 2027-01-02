// ライブの課題曲（Event.songs）だけを扱う、データベースの読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseSongs } from './schedule.logic'
import type { EventWithSongs, Song } from './schedule.types'

export type EventSongsTx = Prisma.TransactionClient

/** この日時からあとのライブと、日時が未定のライブ（近い順） */
export function findEventsFrom(from: Date): Promise<{ id: string; title: string; date: Date | null }[]> {
  return prisma.event.findMany({
    where: { OR: [{ date: { gte: from } }, { date: null }] },
    orderBy: { date: { sort: 'asc', nulls: 'last' } },
    take: 50,
    select: { id: true, title: true, date: true },
  })
}

/**
 * 課題曲のあるライブ（新しい順）。日時が未定のものは含まない
 * @param before この日時より前のものだけにする
 */
export async function findEventsWithSongs(before?: Date): Promise<EventWithSongs[]> {
  const rows = await prisma.event.findMany({
    where: { date: before ? { lt: before } : { not: null }, songs: { not: null } },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
    select: { id: true, title: true, date: true, songs: true },
  })
  return rows.flatMap(({ date, songs, ...event }) => (date ? [{ ...event, date, songs: parseSongs(songs) }] : []))
}

/** この日時からあとで、いちばん近いライブの課題曲。課題曲がまだ無くても、その先のライブは見ない */
export async function findNextEventSongs(from: Date): Promise<Song[]> {
  const row = await prisma.event.findFirst({ where: { date: { gte: from } }, orderBy: [{ date: 'asc' }, { id: 'asc' }], select: { songs: true } })
  return parseSongs(row?.songs ?? null)
}

/** 渡したライブの課題曲（ライブの ID → 曲） */
export async function findSongsOf(eventIds: string[]): Promise<Map<string, Song[]>> {
  if (eventIds.length === 0) return new Map()
  const rows = await prisma.event.findMany({ where: { id: { in: eventIds }, songs: { not: null } }, select: { id: true, songs: true } })
  return new Map(rows.map(({ id, songs }) => [id, parseSongs(songs)]))
}

/** この日時からあとのライブと、日時が未定のライブのうち、課題曲のあるもの。まとめて書き換えるときに、いつも同じ順で行を押さえるため、ID の順に並べる */
export async function findSongsFrom(tx: EventSongsTx, from: Date): Promise<{ id: string; songs: Song[] }[]> {
  const rows = await tx.event.findMany({ where: { songs: { not: null }, OR: [{ date: { gte: from } }, { date: null }] }, orderBy: { id: 'asc' }, select: { id: true, songs: true } })
  return rows.map(({ id, songs }) => ({ id, songs: parseSongs(songs) }))
}

/**
 * 課題曲を書き換える。読んでから書くまでの間、行を押さえる（同時に来た変更を、消さないため）。
 * @param change いまの課題曲（と、ライブの日時）から、新しい課題曲を作る。null を返したら、何も変えない
 * @param keepsUpdatedAt ライブの更新時刻を変えない（メンバーが担当に入る・外れるとき）
 * @returns ライブが無ければ false
 */
export async function changeEventSongs(
  tx: EventSongsTx,
  eventId: string,
  change: (songs: Song[], date: Date | null) => Song[] | null,
  { keepsUpdatedAt = false }: { keepsUpdatedAt?: boolean } = {}
): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ songs: string | null; date: Date | null }[]>`SELECT "songs", "date" FROM "Event" WHERE "id" = ${eventId} FOR UPDATE`
  if (!row) return false
  const songs = change(parseSongs(row.songs), row.date)
  if (!songs) return true
  const json = songs.length > 0 ? JSON.stringify(songs) : null
  // Prisma の update は、更新時刻を必ず変える。変えないときは SQL で書く
  if (keepsUpdatedAt) await tx.$executeRaw`UPDATE "Event" SET "songs" = ${json} WHERE "id" = ${eventId}`
  else await tx.event.update({ where: { id: eventId }, data: { songs: json } })
  return true
}

/**
 * メンバーが担当に入る・外れるときに、課題曲だけを、1つの更新として書き換える。引数と返り値は changeEventSongs と同じ。
 * ライブの更新時刻は変えない（管理者が編集画面を開いていても、その保存を断らないため。担当は、保存のときに重ねる: withMemberChanges）
 */
export function saveEventSongs(eventId: string, change: (songs: Song[], date: Date | null) => Song[]): Promise<boolean> {
  return prisma.$transaction((tx) => changeEventSongs(tx, eventId, change, { keepsUpdatedAt: true }))
}
