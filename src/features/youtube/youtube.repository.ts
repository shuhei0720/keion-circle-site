// YouTube の接続と、上げた動画の記録の読み書き。
import { prisma } from '@/lib/prisma'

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

const VIDEO_SELECT = { id: true, channelId: true, title: true, link: true, createdAt: true } as const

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
