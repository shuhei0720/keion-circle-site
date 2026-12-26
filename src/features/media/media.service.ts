// 写真・動画に関するユースケース（手順と認可）。
import { randomBytes } from 'node:crypto'
import { ValidationError } from '@/lib/errors'
import { assertAdmin } from '@/lib/authorize'
import { deleteImage, hasImage, imagePathOf, readImage, saveImage } from '@/lib/image-storage'
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import {
  abortMultipartUpload,
  deleteVideoObject,
  findVideoObjectSize,
  finishMultipartUpload,
  isMissingUpload,
  listUploadedParts,
  putVideoObject,
  readVideoRange,
  signDownloadUrl,
  signPartUrl,
  startMultipartUpload,
  videoKeyOf,
  videoUrlOf,
} from '@/lib/video-storage'
import {
  MAX_UPLOAD_PARTS,
  buildVideoKey,
  checkUploadedParts,
  cleanVideoMeta,
  deletableVideoKeys,
  isAvatarImagePath,
  isHeavyVideo,
  isJpeg,
  isPostImagePath,
  isVideoKey,
  posterKeyOf,
  sniffImageType,
  videoContentType,
  videoExtensionOf,
} from './media.logic'
import {
  attachLightVideo,
  deleteVideoAsset,
  findPlayUrl,
  findVideoInfos,
  findVideoWeights,
  hasVideoAsset,
  isLightVersion,
  upsertVideoAsset,
} from './media.repository'
import type { HeavyVideo, StoredVideo, VideoInfo } from './media.types'

const MAX_POSTER_BYTES = 400 * 1024
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
/** 1回の依頼で発行する送信用 URL の上限 */
const MAX_SIGN_BATCH = 16

/** 写真の置き場所（用途ごとのフォルダ） */
const IMAGE_FOLDERS = { post: 'event-reports', avatar: 'avatars' } as const

/** 動画の URL の並びを、表示用の情報の並びにする（順番は保つ） */
export async function listVideoInfos(urls: string[]): Promise<VideoInfo[]> {
  const infos = await findVideoInfos(urls)
  return urls.map((url) => infos.get(url)!)
}

/** 渡した動画のうち、軽くしたほうがよいものと、その大きさを返す（順番は保つ） */
export async function listHeavyVideos(actor: Actor, urls: string[]): Promise<HeavyVideo[]> {
  assertAdmin(actor)
  const weights = await findVideoWeights(urls)
  const heavy = urls.filter((url) => videoKeyOf(url) && isHeavyVideo({ url, ...(weights.get(url) ?? { hasLightVersion: false, duration: null, bytes: null }) }))
  return Promise.all(
    heavy.map(async (url) => {
      const known = weights.get(url)?.bytes
      if (known) return { url, bytes: known }
      // 以前のサイトで送った動画は大きさの記録が無いので、保存先に聞く。聞けなくても、一覧は出す
      const bytes = await findVideoObjectSize(videoKeyOf(url)!).catch((err) => {
        log.error('media.videoSize', err)
        return null
      })
      return { url, bytes }
    })
  )
}

/**
 * 送り終えた軽い動画を、保存済みの動画の再生用として登録する（管理者）。元の動画は残す。
 * 呼び出し元は、url と lightUrl がどの報告で使われているかを確かめてから呼ぶこと。
 * すでに軽い動画があれば、送ったほうを消して終わる。
 */
export async function setLightVideo(actor: Actor, url: string, lightUrl: string): Promise<void> {
  assertAdmin(actor)
  if (!videoKeyOf(url) || !isVideoKey(videoKeyOf(lightUrl)) || url === lightUrl) throw new ValidationError('動画の指定が正しくありません')
  if (!(await hasVideoAsset(lightUrl))) {
    // 応答が届かずにやり直された場合は、1回目で済んでいる（ほかの人が先に軽くしていた場合も、することは無い）
    if (await findPlayUrl(url)) return
    throw new ValidationError('送った動画が見つかりませんでした。やり直してください。')
  }
  const attached = await attachLightVideo(url, lightUrl)
  if (!attached) await removeVideos([lightUrl])
  log.info('media.setLightVideo', { userId: actor.id, attached })
}

/** 保存先に実物が無い動画だけを返す（管理画面から直接消された・消したあとの記録に失敗したなど） */
export async function filterMissingVideos(urls: string[]): Promise<string[]> {
  const missing: string[] = []
  for (const url of urls) {
    const key = videoKeyOf(url)
    if (!key || (await findVideoObjectSize(key)) === null) missing.push(url)
  }
  return missing
}

/** 保存先にある動画を、少しずつ読めるようにして返す（管理者。YouTube へ移すのに使う）。無ければ null */
export async function findStoredVideo(actor: Actor, url: string): Promise<StoredVideo | null> {
  assertAdmin(actor)
  const key = videoKeyOf(url)
  if (!key?.startsWith('videos/')) return null
  const size = await findVideoObjectSize(key)
  if (size === null) return null
  const ext = videoExtensionOf(key)
  return { url, size, type: ext ? videoContentType(ext) : 'application/octet-stream', read: (start, end) => readVideoRange(key, start, end) }
}

function assertUploadTarget(key: unknown, uploadId: unknown): asserts key is string {
  if (!isVideoKey(key) || typeof uploadId !== 'string' || !uploadId || uploadId.length > 1024) {
    throw new ValidationError('アップロードの情報が正しくありません')
  }
}

/** 動画のアップロードを始める（管理者）。保存先の名前はサーバーが決める */
export async function startVideoUpload(actor: Actor, fileName: unknown): Promise<{ key: string; uploadId: string }> {
  assertAdmin(actor)
  const ext = typeof fileName === 'string' ? videoExtensionOf(fileName) : null
  if (!ext) throw new ValidationError('対応していない種類の動画です（mp4 / mov / m4v / webm）')
  const key = buildVideoKey(new Date(), randomBytes(6).toString('hex'), ext)
  const uploadId = await startMultipartUpload(key, videoContentType(ext))
  return { key, uploadId }
}

/** パートを送るための URL を発行する（管理者） */
export async function signVideoParts(actor: Actor, key: unknown, uploadId: unknown, partNumbers: unknown): Promise<Record<number, string>> {
  assertAdmin(actor)
  assertUploadTarget(key, uploadId)
  const numbers = Array.isArray(partNumbers) ? partNumbers : []
  if (numbers.length === 0 || numbers.length > MAX_SIGN_BATCH || !numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_UPLOAD_PARTS)) {
    throw new ValidationError('動画が大きすぎるか、送信の情報が正しくありません')
  }
  const urls: Record<number, string> = {}
  await Promise.all(numbers.map(async (n: number) => (urls[n] = await signPartUrl(key, uploadId as string, n))))
  return urls
}

/** すべてのパートを送り終えたあと、1つの動画にまとめて登録する（管理者） */
export async function completeVideoUpload(
  actor: Actor,
  key: unknown,
  uploadId: unknown,
  meta: { width?: unknown; height?: unknown; duration?: unknown },
  poster: Uint8Array | null
): Promise<{ url: string }> {
  assertAdmin(actor)
  assertUploadTarget(key, uploadId)
  const started = Date.now()
  const url = videoUrlOf(key)
  let bytes: number
  let partCount = 0
  try {
    const parts = await listUploadedParts(key, uploadId as string)
    const problem = checkUploadedParts(parts)
    if (problem) throw new ValidationError(`動画を保存できませんでした。${problem}`)
    await finishMultipartUpload(key, uploadId as string, parts)
    bytes = parts.reduce((sum, part) => sum + part.size, 0)
    partCount = parts.length
  } catch (err) {
    if (!isMissingUpload(err)) throw err
    // 前回の「完了」が保存先では済んでいて、応答だけが届かなかった場合（通信の途切れ）。
    // ブラウザがやり直してくるので、動画がすでにあれば、同じ結果を返す
    const stored = await findVideoObjectSize(key)
    if (stored === null) throw new ValidationError('アップロードが見つかりませんでした。動画を選び直してください。')
    // すでに登録まで済んでいれば、何も書き換えない（登録済みの動画の情報を、あとから差し替えさせない）
    if (await hasVideoAsset(url)) return { url }
    bytes = stored
  }

  let posterUrl: string | null = null
  if (poster && poster.length <= MAX_POSTER_BYTES && isJpeg(poster)) {
    // 静止画の保存に失敗しても、動画の登録は成功のままにする（再生は静止画なしでもできる）
    try {
      const posterKey = posterKeyOf(key)
      await putVideoObject(posterKey, poster, 'image/jpeg')
      posterUrl = videoUrlOf(posterKey)
    } catch (err) {
      log.error('media.savePoster', err, { userId: actor.id })
    }
  }
  await upsertVideoAsset({ url, posterUrl, ...cleanVideoMeta(meta), bytes })
  log.info('media.completeVideoUpload', { userId: actor.id, parts: partCount, bytes, ms: Date.now() - started })
  return { url }
}

/** 途中でやめたアップロードを片付ける（管理者） */
export async function abortVideoUpload(actor: Actor, key: unknown, uploadId: unknown): Promise<void> {
  assertAdmin(actor)
  assertUploadTarget(key, uploadId)
  await abortMultipartUpload(key, uploadId as string)
}

/**
 * 使われなくなった動画を保存先から消す。失敗しても呼び出し元の処理は止めない
 * （報告の保存を優先し、消し残しはログから追えるようにする）。
 * @returns 消した動画の URL（名前の形が違って消さなかったものは含めない）
 */
export async function removeVideos(urls: string[]): Promise<string[]> {
  const removed: string[] = []
  for (const url of urls) {
    try {
      // ほかの動画の再生用になっているものは消さない（消すと、その動画が再生できなくなる）
      if (await isLightVersion(url)) continue
      // 元の動画に加えて、再生用に変換した軽い動画も消す
      const playUrl = await findPlayUrl(url)
      const original = videoKeyOf(url)
      const keys = deletableVideoKeys([original, playUrl ? videoKeyOf(playUrl) : null])
      for (const key of keys) await deleteVideoObject(key)
      await deleteVideoAsset(url)
      if (original && keys.includes(original)) removed.push(url)
    } catch (err) {
      log.error('media.removeVideo', err)
    }
  }
  return removed
}

async function removeImages(urls: string[], isOurs: (path: unknown) => boolean): Promise<void> {
  for (const url of urls) {
    // このサイトが付けた名前のファイルだけを消す。それ以外（以前の形式の名前、別の用途のファイル）には触らない
    if (!isOurs(imagePathOf(url))) continue
    try {
      await deleteImage(url)
    } catch (err) {
      log.error('media.removeImage', err)
    }
  }
}

/** 使われなくなった活動報告の写真を、保存先から消す。失敗しても呼び出し元の処理は止めない */
export function removePostImages(urls: string[]): Promise<void> {
  return removeImages(urls, isPostImagePath)
}

/** 使われなくなったアイコンを、保存先から消す。失敗しても呼び出し元の処理は止めない */
export function removeAvatarImages(urls: string[]): Promise<void> {
  return removeImages(urls, isAvatarImagePath)
}

/** 管理者が動画を保存するための URL を返す */
export async function getVideoDownloadUrl(actor: Actor, url: unknown): Promise<string> {
  assertAdmin(actor)
  const key = typeof url === 'string' ? videoKeyOf(url) : null
  if (!key || !key.startsWith('videos/')) throw new ValidationError('動画の指定が正しくありません')
  return signDownloadUrl(key, key.split('/').pop()!)
}

/**
 * 渡した写真・動画（YouTube を除く）のうち、保存先にもう無いものを選ぶ。
 * 保存先に聞けなかったものは、有るとみなす（一時的な不調で、報告の公開まで止めない）
 */
export async function findMissingMedia(urls: string[]): Promise<string[]> {
  const exists = await Promise.all(
    urls.map(async (url) => {
      const key = videoKeyOf(url)
      const path = imagePathOf(url)
      // サイトが付けた名前の形でなければ、保存先に聞かない（ほかのファイルの有無を調べるのに使わせない）
      if (key ? !isVideoKey(key) : !isPostImagePath(path) && !isAvatarImagePath(path)) return false
      try {
        return key ? (await findVideoObjectSize(key)) !== null : await hasImage(url)
      } catch (err) {
        log.error('media.exists', err)
        return true
      }
    })
  )
  return urls.filter((_, index) => !exists[index])
}

/** 写真を保存する。活動報告の写真は管理者だけ、アイコンは本人なら誰でも */
export async function storeImage(actor: Actor, purpose: unknown, bytes: Uint8Array): Promise<{ url: string }> {
  if (purpose !== 'post' && purpose !== 'avatar') throw new ValidationError('写真の用途が正しくありません')
  if (purpose === 'post') assertAdmin(actor)
  if (bytes.length === 0) throw new ValidationError('写真を選んでください')
  if (bytes.length > MAX_IMAGE_BYTES) throw new ValidationError('写真が大きすぎます（4MB まで）')
  const type = sniffImageType(bytes)
  if (!type) throw new ValidationError('対応していない種類の画像です（JPEG / PNG / WebP / GIF）')
  const name = purpose === 'avatar' ? `${actor.id}_${Date.now()}` : `${Date.now()}-${randomBytes(6).toString('hex')}`
  const url = await saveImage(`${IMAGE_FOLDERS[purpose]}/${name}.${type.ext}`, bytes, type.contentType)
  return { url }
}

/**
 * 送り終えた写真を、自分のアイコン用の URL にする。活動報告用に送った写真なら、アイコン用の場所へ写す
 * （同じファイルを使うと、報告を消したときにアイコンも消えてしまう）。
 */
export async function prepareAvatarImage(actor: Actor, url: string): Promise<string> {
  if (!isPostImagePath(imagePathOf(url))) return url
  return (await storeImage(actor, 'avatar', await readImage(url))).url
}
