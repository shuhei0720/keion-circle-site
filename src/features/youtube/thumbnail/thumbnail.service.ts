// 動画のサムネを作って YouTube に付けるユースケース（写真を置く・付ける・片付ける）。
// どの報告の動画に、どの文字を入れるかは、活動報告の側（post-thumbnails.service.ts）が決める。
import { randomUUID } from 'node:crypto'
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { deleteVideoObject, putVideoObject, readVideoObject, videoKeyOf, videoUrlOf } from '@/lib/video-storage'
import { YouTubeApiError, YouTubeDisconnectedError, getStills, setThumbnail } from '@/lib/youtube-api'
import { withYouTube } from '../youtube-connection.service'
import { refusalMessage } from '../youtube.logic'
import { findVideoPhotos, forgetChosenPhotos, removeVideoRecord, replaceVideoPhotos, setChosenPhoto, setThumbnailMark } from '../youtube.repository'
import { WRONG_PHOTOS, choosePhoto, thumbnailMark } from './thumbnail.logic'
import type { ThumbnailText, VideoPhotos } from './thumbnail.types'

/** 画像を作る部品。重いので、使うときに読み込む（活動報告を開くだけのときに、読み込ませない） */
const loadPainter = () => import('./thumbnail-image')

/** 上げてからこれだけ経つまでは、YouTube のコマから写真を取らない。処理の途中だと、小さいコマしか無い */
const STILLS_DELAY_MS = 6 * 60 * 60 * 1000
/** 置く写真の名前。消すときに、動画の本体などを間違って消さないように確かめる */
const PHOTO_KEY = /^thumbnails\/[\w-]+\/[0-9a-f-]{36}\.jpg$/
const NOT_APPLIED = 'YouTube にサムネを付けられませんでした。翌朝までに自動でもう一度付けます。'
const OTHER_CHANNEL = '前につないでいたチャンネルの動画なので、サムネを変えられません。'
const UNVERIFIED = 'YouTube がサムネの変更を断りました。チャンネルの電話番号の確認が済んでいるか確かめてください。'

// ---------- 写真 ----------

/** 保存先の写真を消す。消せなくても、本体の処理は止めない */
async function deletePhotoFiles(keys: string[]): Promise<void> {
  await Promise.all(keys.map((key) => deleteVideoObject(key).catch((err) => log.error('youtube.removePhoto', err, { key }))))
}

/** 使わなくなった写真を消す。その写真を選んでいた動画は、選び直す前に戻す */
async function removePhotos(urls: string[]): Promise<void> {
  if (urls.length === 0) return
  await forgetChosenPhotos(urls)
  await deletePhotoFiles(urls.map(videoKeyOf).filter((key) => key !== null && PHOTO_KEY.test(key)) as string[])
}

/** 写真を保存先に置いて、記録する。その間に動画が消えた・ほかの写真に入れ替わったときは、置いた写真を片付けて何も変えない */
async function storePhotos(id: string, photos: Uint8Array[], blurred: boolean, replaced: string[]): Promise<void> {
  const keys = photos.map(() => `thumbnails/${id}/${randomUUID()}.jpg`)
  let recorded = false
  try {
    // 1枚に失敗しても、残りを置き終わるまで待つ（片付けたあとに置かれて、残らないように）
    const results = await Promise.allSettled(keys.map((key, index) => putVideoObject(key, photos[index], 'image/jpeg')))
    for (const result of results) if (result.status === 'rejected') throw result.reason
    recorded = await replaceVideoPhotos(id, replaced, keys.map(videoUrlOf), blurred)
  } finally {
    if (!recorded) await deletePhotoFiles(keys)
  }
  if (recorded) await removePhotos(replaced)
}

/**
 * ブラウザが動画から取った写真を保存する。このサイトから上げた動画だけを受け付ける。
 * 読み込みが途中で切れたときの写真（complete でないもの）は、まだ1枚も無いときだけ使う
 */
export async function savePhotos(id: string, photos: Uint8Array[], { blurred, complete }: { blurred: boolean; complete: boolean }): Promise<void> {
  const [video] = await findVideoPhotos([id])
  if (!video) throw new ValidationError('このサイトから上げた動画ではありません')
  if (!complete && video.photoUrls.length > 0) return
  const { isReadable } = await loadPainter()
  for (const photo of photos) if (!(await isReadable(photo))) throw new ValidationError(WRONG_PHOTOS)
  await storePhotos(id, photos, blurred, video.photoUrls)
}

/** YouTube が作ったコマから写真を取って保存する。まだ取れなければ（処理中なら）false。もう写真があれば、何もしない */
export async function savePhotosFromYouTube(id: string, now: Date): Promise<boolean> {
  const [video] = await findVideoPhotos([id])
  if (!video) throw new ValidationError('このサイトから上げた動画ではありません')
  if (video.photoUrls.length > 0) return true
  if (now.getTime() - video.createdAt.getTime() < STILLS_DELAY_MS) return false
  const stills = await getStills(id)
  if (stills.length === 0) return false
  const { photos, blurred } = await (await loadPainter()).photosFromStills(stills)
  await storePhotos(id, photos, blurred, [])
  return true
}

/** 記録を、ids の順に返す */
async function findInOrder(ids: string[]) {
  const found = new Map((await findVideoPhotos(ids)).map((video) => [video.id, video]))
  return ids.flatMap((id) => found.get(id) ?? [])
}

/** サムネ用の写真。ids の順に返す */
export const listVideoPhotos = (ids: string[]): Promise<(VideoPhotos & { sourceUrl: string | null; thumbnail: string | null })[]> => findInOrder(ids)

/** 写真を選び直す */
export const chooseVideoPhoto = (id: string, photoUrl: string): Promise<void> => setChosenPhoto(id, photoUrl)

/** 消した動画の記録と、サムネ用の写真を片付ける */
export async function forgetVideo(id: string): Promise<void> {
  await removePhotos(await removeVideoRecord(id))
}

// ---------- 付ける ----------

/** どの動画でも同じ結果になる失敗（1日の上限・接続切れなど）なら、例外にする。残りの動画を試さずに止めるため */
function throwIfHopeless(err: unknown): void {
  if (err instanceof YouTubeDisconnectedError) throw err
  if (!(err instanceof YouTubeApiError)) return
  if (refusalMessage(err.status, err.reason)) throw err
}

/**
 * 同じ報告に付いた動画に、サムネを付ける。前と同じ中身なら何もしない。写真の無い動画は飛ばす。
 * 1本の失敗（YouTube 側で消されているなど）で、残りを止めない
 * @param group 報告に付いた全部の動画（報告の中の順）。ずっとピンぼけの動画は、この中から写真を借りる
 * @param inTime 偽になったら、残りを次の回に回す
 * @returns 付けられなかった動画と、画面に出す理由
 */
export async function applyThumbnails(targets: { id: string; text: ThumbnailText }[], group: string[], inTime = () => true): Promise<{ id: string; message: string }[]> {
  const ordered = await findInOrder(group)
  const changed = targets.flatMap(({ id, text }) => {
    const video = ordered.find((one) => one.id === id)
    const photoUrl = video && choosePhoto(video, ordered)
    if (!video || !photoUrl) return []
    const mark = thumbnailMark(photoUrl, text)
    return video.thumbnail === mark ? [] : [{ id, channelId: video.channelId, photoUrl, text, mark }]
  })
  const failed: { id: string; message: string }[] = []
  if (changed.length === 0) return failed
  const { drawThumbnail } = await loadPainter()
  await withYouTube(async (token, { channelId }) => {
    for (const { id, photoUrl, text, mark, ...video } of changed) {
      if (!inTime()) return
      if (video.channelId !== channelId) {
        failed.push({ id, message: OTHER_CHANNEL })
        continue
      }
      try {
        const key = videoKeyOf(photoUrl)
        if (!key) throw new Error('写真の場所が分かりません')
        await setThumbnail(token, id, await drawThumbnail(await readVideoObject(key), text))
        await setThumbnailMark(id, mark)
        log.info('youtube.thumbnail', { videoId: id })
      } catch (err) {
        throwIfHopeless(err)
        log.error('youtube.thumbnail', err, { videoId: id })
        failed.push({ id, message: err instanceof YouTubeApiError && err.reason === 'forbidden' ? UNVERIFIED : NOT_APPLIED })
      }
    }
  })
  return failed
}

/** いまの写真と文字で作った、サムネの画像。まだ写真が無ければ null */
export async function previewThumbnail(photoUrl: string | null, text: ThumbnailText): Promise<Uint8Array<ArrayBuffer> | null> {
  const key = photoUrl && videoKeyOf(photoUrl)
  return key ? (await loadPainter()).drawThumbnail(await readVideoObject(key), text) : null
}
