// イベントの課題曲（Event.songs）だけを扱う、データベースの読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { parseSongs } from './schedule.logic'
import type { Song } from './schedule.types'

export type EventSongsTx = Prisma.TransactionClient

/** この日時からあとのイベントと、日時が未定のイベント（近い順） */
export function findEventsFrom(from: Date): Promise<{ id: string; title: string; date: Date | null }[]> {
  return prisma.event.findMany({
    where: { OR: [{ date: { gte: from } }, { date: null }] },
    orderBy: { date: { sort: 'asc', nulls: 'last' } },
    take: 50,
    select: { id: true, title: true, date: true },
  })
}

/**
 * 課題曲を書き換える。読んでから書くまでの間、行を押さえる（同時に来た変更を、消さないため）。
 * @param change いまの課題曲から、新しい課題曲を作る。null を返したら、何も変えない
 * @returns イベントが無ければ false
 */
export async function changeEventSongs(tx: EventSongsTx, eventId: string, change: (songs: Song[]) => Song[] | null): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ songs: string | null }[]>`SELECT "songs" FROM "Event" WHERE "id" = ${eventId} FOR UPDATE`
  if (!row) return false
  const songs = change(parseSongs(row.songs))
  if (songs) await tx.event.update({ where: { id: eventId }, data: { songs: songs.length > 0 ? JSON.stringify(songs) : null } })
  return true
}
