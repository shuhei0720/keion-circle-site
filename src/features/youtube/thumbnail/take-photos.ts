// 動画から、サムネ用の写真を取り出す（ブラウザ専用）。
import { UploadError } from '@/features/media/upload/upload-api'
import { blobToBase64 } from '@/features/media/upload/video-poster'
import { MAX_PHOTOS, SCORE_WIDTH, chooseCrop, pickFrames, scoreFrame } from './frame.logic'
import { THUMBNAIL } from './thumbnail.types'

const FRAMES = 24
/** 1コマを待つ長さ。保存先の動画は、読み込みに時間がかかる */
const STEP_MS = 15_000
/** 続けてこれだけ読めなければ、あきらめる */
const MAX_MISSES = 3
/** 1回に送れる量（文字数）。サーバーが受け取れるのは 4.5MB まで */
const MAX_LENGTH = 3_800_000

const UNREADABLE = '元の動画を読み込めませんでした。やり直してください。次も読み込めなければ、YouTube の画像から作ります。'

export type TakenPhotos = {
  /** base64 の JPEG。良い順 */
  photos: string[]
  blurred: boolean
  /** 動画の終わりまで見たか。途中から読めなくなったら false */
  complete: boolean
}

type Options = { signal: AbortSignal; onProgress?: (ratio: number) => void }

/** その知らせが来るまで待つ。来なければ false */
function waitFor(video: HTMLVideoElement, event: 'loadedmetadata' | 'loadeddata' | 'seeked', signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(false)
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      video.removeEventListener(event, success)
      video.removeEventListener('error', failure)
      signal.removeEventListener('abort', failure)
      resolve(ok)
    }
    const success = () => finish(true)
    const failure = () => finish(false)
    const timer = setTimeout(failure, STEP_MS)
    video.addEventListener(event, success)
    video.addEventListener('error', failure)
    signal.addEventListener('abort', failure)
  })
}

function newCanvas(width: number, height: number, reads: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: reads })
  if (context) context.imageSmoothingQuality = 'high'
  return { canvas, context }
}

/** いま見えているコマに点を付け、使う所だけを切り抜く */
async function takeFrame(video: HTMLVideoElement): Promise<{ sharp: number; score: number; blob: Blob } | null> {
  const { videoWidth, videoHeight } = video
  const small = newCanvas(SCORE_WIDTH, Math.max(1, Math.round((SCORE_WIDTH * videoHeight) / videoWidth)), true)
  if (!small.context) return null
  small.context.drawImage(video, 0, 0, small.canvas.width, small.canvas.height)
  const pixels = small.context.getImageData(0, 0, small.canvas.width, small.canvas.height)
  const crop = chooseCrop(pixels, videoWidth)

  const [cropWidth, cropHeight] = [crop.width * videoWidth, crop.height * videoHeight]
  const width = Math.min(THUMBNAIL.width, Math.round(cropWidth))
  // あとから大きさを変えると、縮め方の設定が元に戻る
  const photo = newCanvas(width, Math.round((width * cropHeight) / cropWidth), false)
  photo.context?.drawImage(video, crop.x * videoWidth, crop.y * videoHeight, cropWidth, cropHeight, 0, 0, photo.canvas.width, photo.canvas.height)
  // 絵を描けなかった canvas は、真っ黒な写真になる
  const blob = photo.context && (await new Promise<Blob | null>((resolve) => photo.canvas.toBlob(resolve, 'image/jpeg', 0.85)))
  // iPhone は、使える canvas の合計に上限がある。片付けを待たずに手放す
  photo.canvas.width = small.canvas.width = 0
  return blob && { ...scoreFrame(pixels), blob }
}

/**
 * 動画から24コマ取り出し、良いものを選ぶ。
 * このブラウザで開けない形式などで、取れなければ null
 * @param source 端末の中の動画か、保存先の動画の URL
 */
export async function takePhotos(source: File | string, { signal, onProgress }: Options): Promise<TakenPhotos | null> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  const video = document.createElement('video')
  // よそから読んだ動画は、これが無いと、コマを取り出せない
  if (typeof source === 'string') video.crossOrigin = 'anonymous'
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    video.src = url
    // iPhone の Safari は、preload を付けても大きさと長さしか読まない。これを呼ばないと、コマの絵が届かない
    video.load()
    if (!(await waitFor(video, 'loadedmetadata', signal))) return null
    const { videoWidth, videoHeight, duration } = video
    if (!videoWidth || !videoHeight || !Number.isFinite(duration) || duration <= 0) return null
    const frames: { sharp: number; score: number; blob: Blob }[] = []
    let misses = 0
    for (let i = 0; i < FRAMES && misses < MAX_MISSES; i += 1) {
      const arrived = waitFor(video, 'seeked', signal)
      video.currentTime = (duration * (i + 0.5)) / FRAMES
      // 位置が変わっても、絵が届いていないことがある
      const shown = (await arrived) && (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA || (await waitFor(video, 'loadeddata', signal)))
      signal.throwIfAborted()
      const frame = shown ? await takeFrame(video) : null
      misses = frame ? 0 : misses + 1
      if (frame) frames.push(frame)
      onProgress?.((i + 1) / FRAMES)
    }
    const { photos, blurred } = pickFrames(frames)
    // 真っ黒な絵しか取れなかったとき（動画の形式によっては、失敗せずに黒くなる）
    if (photos.every(({ sharp }) => sharp < 1)) return null
    const encoded = await Promise.all(photos.slice(0, MAX_PHOTOS).map(({ blob }) => blobToBase64(blob)))
    let length = 0
    return { photos: encoded.filter((photo, index) => (length += photo.length) <= MAX_LENGTH || index === 0), blurred, complete: misses < MAX_MISSES }
  } finally {
    video.removeAttribute('src')
    video.load()
    if (typeof source !== 'string') URL.revokeObjectURL(url)
  }
}

/**
 * 保存先に残っている、元の動画から取る。最後まで読めなければ、1回目は例外にしてやり直させる（通信の途切れのことがある）。
 * 2回目は、取れた分で進める。1枚も取れなければ null
 */
export async function takePhotosFromOriginal(url: string, { retried, ...options }: Options & { retried: boolean }): Promise<TakenPhotos | null> {
  const taken = await takePhotos(url, options).catch(() => null)
  options.signal.throwIfAborted()
  if (!retried && !taken?.complete) throw new UploadError(UNREADABLE)
  return taken
}
