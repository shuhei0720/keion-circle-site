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

/** 再生用に変換した動画の URL（無ければ null） */
export async function findPlayUrl(url: string): Promise<string | null> {
  const asset = await prisma.videoAsset.findUnique({ where: { url }, select: { playUrl: true } })
  return asset?.playUrl ?? null
}

export async function deleteVideoAsset(url: string): Promise<void> {
  await prisma.videoAsset.deleteMany({ where: { url } })
}
