// 動画に付けた曲の、データベースの読み書き。
import { prisma } from '@/lib/prisma'
import type { VideoSong } from './post-songs.types'

export type StoredSong = VideoSong & { eventId: string | null }

const SONG_SELECT = { videoUrl: true, title: true, startSeconds: true, eventId: true } as const

const toStored = ({ startSeconds, ...row }: Omit<StoredSong, 'start'> & { startSeconds: number }): StoredSong => ({ ...row, start: startSeconds })

export async function findPostSongs(postId: string): Promise<StoredSong[]> {
  return (await prisma.postSong.findMany({ where: { postId }, select: SONG_SELECT, orderBy: { startSeconds: 'asc' } })).map(toStored)
}

/**
 * 報告に付いた曲を、まるごと入れ替える。
 * @param isExpected 読んでから書くまでの間に、ほかの人が変えていないか
 * @returns 変わっていたら、何も変えずに false
 */
export function replacePostSongs(postId: string, songs: StoredSong[], isExpected: (current: StoredSong[]) => boolean): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // 同時に来た保存を、1つずつにする
    await tx.$queryRaw`SELECT "id" FROM "Post" WHERE "id" = ${postId} FOR UPDATE`
    const current = await tx.postSong.findMany({ where: { postId }, select: SONG_SELECT, orderBy: { startSeconds: 'asc' } })
    if (!isExpected(current.map(toStored))) return false
    await tx.postSong.deleteMany({ where: { postId } })
    await tx.postSong.createMany({ data: songs.map(({ start, ...song }) => ({ ...song, startSeconds: start, postId })) })
    return true
  })
}

/** このライブの曲として、動画に付いている曲名 */
export async function findVideoTitles(eventId: string): Promise<string[]> {
  return (await prisma.postSong.findMany({ where: { eventId }, distinct: ['title'], select: { title: true } })).map(({ title }) => title)
}

/** ライブの課題曲の題名を直したとき、動画に付いた曲の題名も直す */
export async function renamePostSongs(eventId: string, renamed: { from: string; to: string }[]): Promise<void> {
  if (renamed.length > 0) await prisma.$transaction(renamed.map(({ from, to }) => prisma.postSong.updateMany({ where: { eventId, title: from }, data: { title: to } })))
}

/** これらのライブの曲が付いた、公開済みの報告 */
export async function findPublishedSongs(eventIds: string[]) {
  const rows = await prisma.postSong.findMany({
    where: { eventId: { in: eventIds }, post: { status: 'published' } },
    orderBy: [{ post: { createdAt: 'desc' } }, { startSeconds: 'asc' }],
    select: { ...SONG_SELECT, post: { select: { id: true, title: true, youtubeUrls: true, videoUrls: true } } },
  })
  return rows.map(({ post, ...row }) => ({ ...toStored(row), post }))
}

/** これらのライブの、公開済みの報告 */
export function findEventReports(eventIds: string[]): Promise<{ id: string; eventId: string | null; images: string[] }[]> {
  return prisma.post.findMany({ where: { eventId: { in: eventIds }, status: 'published' }, select: { id: true, eventId: true, images: true } })
}
