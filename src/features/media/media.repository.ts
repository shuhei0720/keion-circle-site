// 動画の付帯情報（VideoAsset）の読み書き。
import { prisma } from '@/lib/prisma'
import type { VideoInfo } from './media.types'

/** 動画の URL ごとの表示情報を返す。登録の無い URL は、URL だけの情報にする（古い動画もそのまま再生できる） */
export async function findVideoInfos(urls: string[]): Promise<Map<string, VideoInfo>> {
  const infos = new Map<string, VideoInfo>()
  for (const url of urls) infos.set(url, { url, playUrl: url, posterUrl: null, width: null, height: null, duration: null })
  if (urls.length === 0) return infos
  const assets = await prisma.videoAsset.findMany({ where: { url: { in: [...new Set(urls)] } } })
  for (const asset of assets) {
    infos.set(asset.url, {
      url: asset.url,
      playUrl: asset.playUrl ?? asset.url,
      posterUrl: asset.posterUrl,
      width: asset.width,
      height: asset.height,
      duration: asset.duration,
    })
  }
  return infos
}

export async function upsertVideoAsset(asset: {
  url: string
  posterUrl: string | null
  width: number | null
  height: number | null
  duration: number | null
  bytes: number | null
}): Promise<void> {
  const data = {
    posterUrl: asset.posterUrl,
    width: asset.width,
    height: asset.height,
    duration: asset.duration,
    bytes: asset.bytes === null ? null : BigInt(Math.round(asset.bytes)),
  }
  await prisma.videoAsset.upsert({ where: { url: asset.url }, update: data, create: { url: asset.url, ...data } })
}

export async function hasVideoAsset(url: string): Promise<boolean> {
  return (await prisma.videoAsset.count({ where: { url } })) > 0
}

/** 軽くする対象かどうかを判断するための情報。登録の無い URL は含まれない */
export async function findVideoWeights(urls: string[]): Promise<Map<string, { hasLightVersion: boolean; duration: number | null; bytes: number | null }>> {
  const rows = await prisma.videoAsset.findMany({ where: { url: { in: urls } }, select: { url: true, playUrl: true, duration: true, bytes: true } })
  return new Map(rows.map((row) => [row.url, { hasLightVersion: row.playUrl !== null, duration: row.duration, bytes: row.bytes === null ? null : Number(row.bytes) }]))
}

/**
 * 送り終えた軽い動画（lightUrl）を、元の動画（url）の再生用にする。
 * すでに再生用の動画があれば、何も変えずに false を返す（2人が同時に軽くしたときは、先に終わったほうを残す）。
 */
export async function attachLightVideo(url: string, lightUrl: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const light = await tx.videoAsset.findUnique({ where: { url: lightUrl } })
    if (!light) return false
    await tx.videoAsset.createMany({ data: [{ url }], skipDuplicates: true })
    // 静止画を作れなかったときは、元の動画の静止画をそのまま使う
    const { posterUrl, width, height, duration, bytes } = light
    const { count } = await tx.videoAsset.updateMany({ where: { url, playUrl: null }, data: { playUrl: lightUrl, posterUrl: posterUrl ?? undefined, width, height, duration, bytes } })
    if (count === 0) return false
    // 軽い動画は、これからは元の動画の一部として扱う（単独の動画としての登録は要らない）
    await tx.videoAsset.deleteMany({ where: { url: lightUrl } })
    return true
  })
}

/** ほかの動画の再生用として使われているか */
export async function isLightVersion(url: string): Promise<boolean> {
  return (await prisma.videoAsset.count({ where: { playUrl: url } })) > 0
}

/** 再生用に変換した動画の URL（無ければ null） */
export async function findPlayUrl(url: string): Promise<string | null> {
  const asset = await prisma.videoAsset.findUnique({ where: { url }, select: { playUrl: true } })
  return asset?.playUrl ?? null
}

export async function deleteVideoAsset(url: string): Promise<void> {
  await prisma.videoAsset.deleteMany({ where: { url } })
}
