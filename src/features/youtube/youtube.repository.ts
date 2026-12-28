// YouTube の接続と、上げた動画の記録の読み書き。
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { MovedVideo } from './youtube.types'

const MAIN = 'main'

export function findConnection() {
  return prisma.youTubeConnection.findUnique({ where: { id: MAIN } })
}

export async function saveConnection(data: { channelId: string; channelTitle: string; refreshToken: string; connectedById: string }, now: Date): Promise<void> {
  const values = { ...data, connectedAt: now, expiredAt: null }
  await prisma.youTubeConnection.upsert({ where: { id: MAIN }, update: values, create: { id: MAIN, ...values } })
}

/** 鍵が使えなくなったことを記録する。その間につなぎ直されていたら（鍵が違えば）、何もしない */
export async function markConnectionExpired(refreshToken: string, now: Date): Promise<void> {
  await prisma.youTubeConnection.updateMany({ where: { id: MAIN, refreshToken, expiredAt: null }, data: { expiredAt: now } })
}

/** 接続を消す。その間につなぎ直されていたら（鍵が違えば）、新しい接続は残す */
export async function removeConnection(refreshToken: string): Promise<void> {
  await prisma.youTubeConnection.deleteMany({ where: { id: MAIN, refreshToken } })
}

const VIDEO_SELECT = { id: true, channelId: true, title: true, link: true, createdAt: true, sourceUrl: true } as const

export function listVideoRecords() {
  return prisma.youTubeVideo.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: VIDEO_SELECT })
}

export function findVideoRecords(ids: string[]) {
  return prisma.youTubeVideo.findMany({ where: { id: { in: ids } }, select: VIDEO_SELECT })
}

/** 上げた動画を記録する。すでにあれば何も変えない（応答が届かずにやり直された場合） */
export async function addVideoRecord(video: { id: string; channelId: string; title: string; createdById: string | null; createdAt?: Date }): Promise<void> {
  await prisma.youTubeVideo.createMany({ data: [video], skipDuplicates: true })
}

export async function setVideoText(id: string, title: string, link: string | null): Promise<void> {
  await prisma.youTubeVideo.updateMany({ where: { id }, data: { title, link } })
}

export async function removeVideoRecord(id: string): Promise<void> {
  await prisma.youTubeVideo.deleteMany({ where: { id } })
}

// ---------- 保存先から移した動画 ----------

/** 移した動画の記録。urls を渡すと、その動画を移したものだけを返す */
export async function findMovedVideos(urls?: string[]): Promise<MovedVideo[]> {
  const rows = await prisma.youTubeVideo.findMany({ where: { sourceUrl: urls ? { in: urls } : { not: null } }, orderBy: { createdAt: 'asc' }, select: { id: true, channelId: true, sourceUrl: true, createdAt: true } })
  return rows.flatMap(({ sourceUrl, ...row }) => (sourceUrl ? [{ ...row, sourceUrl }] : []))
}

/**
 * 移した動画を記録する。「動画の管理」が先に見つけて記録していたら、元の URL を足す。
 * その YouTube の動画に、別の動画を移した記録があるときは、例外になる
 * @returns 記録にある動画の ID。同じ動画がもう移してあれば、先に移したほう
 */
export async function addMovedVideo(video: { id: string; channelId: string; title: string; sourceUrl: string; createdById: string }): Promise<string> {
  const { id, title, sourceUrl } = video
  try {
    const { count } = await prisma.youTubeVideo.updateMany({ where: { id, OR: [{ sourceUrl: null }, { sourceUrl }] }, data: { title, sourceUrl } })
    if (count === 0) await prisma.youTubeVideo.create({ data: video })
    return id
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') throw err
    const moves = await prisma.youTubeVideo.findMany({ where: { sourceUrl: { not: null }, OR: [{ id }, { sourceUrl }] }, select: { id: true, sourceUrl: true } })
    const first = moves.find((move) => move.sourceUrl === sourceUrl)
    if (!first || moves.some((move) => move.sourceUrl !== sourceUrl)) throw err
    return first.id
  }
}

/** 元の動画を消したあと、記録から元の URL を外す */
export async function forgetSources(urls: string[]): Promise<void> {
  await prisma.youTubeVideo.updateMany({ where: { sourceUrl: { in: urls } }, data: { sourceUrl: null } })
}
