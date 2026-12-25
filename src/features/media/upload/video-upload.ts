// 動画を、端末の中で軽い形に変換しながら保存先へ送る（ブラウザ専用）。
//
// 流れ:
//   1. 動画を調べて、変換の方針を決める（video-plan.ts）
//   2. 変換しながら、できた分から小分けで送る（メモリに全体を載せない。1時間の動画でも同じ動き）
//   3. 変換できない端末・動画のときは、元の動画をそのまま小分けで送る
//
// 保存済みの動画を軽くするときも、読み込む元が URL になるだけで、同じ流れを使う（reconvertVideo）。
import { PART_SIZE, PartAssembler } from './part-assembler'
import { MAX_UPLOAD_PARTS } from '../media.logic'
import { PartUploader, TOO_LARGE } from './part-uploader'
import { UploadError, abortUpload, completeUpload, createUpload, type UploadTarget } from './upload-api'
import { losesAudio, overallRatio, planVideo, type VideoPlan } from './video-plan'

export type VideoUploadProgress = {
  /** いま何をしているか */
  phase: 'checking' | 'converting' | 'sending' | 'finishing'
  /** 全体の進み具合（0〜1） */
  ratio: number
  /** 送り終えた量（バイト） */
  sentBytes: number
  /** 始めてから経った時間（秒） */
  elapsed: number
}

export type VideoUploadResult = {
  url: string
  /** 軽い形に変換して送ったか（false なら元の動画のまま） */
  converted: boolean
  bytes: number
}

type UploadOptions = {
  signal: AbortSignal
  onProgress?: (progress: VideoUploadProgress) => void
}

type Options = {
  signal: AbortSignal
  onProgress?: (progress: Omit<VideoUploadProgress, 'elapsed'>) => void
}

/** 進み具合の知らせに、始めてから経った時間を付ける（残り時間の目安を出すため） */
function withElapsed({ signal, onProgress }: UploadOptions): Options {
  const startedAt = Date.now()
  return { signal, onProgress: (progress) => onProgress?.({ ...progress, elapsed: (Date.now() - startedAt) / 1000 }) }
}

type Meta = { width: number | null; height: number | null; duration: number | null; poster: string | null }

const POSTER_WIDTH = 640

/** 変換をあきらめて、元の動画をそのまま送るべき状況 */
class ConversionUnavailable extends Error {}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

async function canvasToPoster(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<string | null> {
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
      : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
  return blob ? blobToBase64(blob) : null
}

/**
 * 変換できないときの保険として、ブラウザの再生機能で動画の大きさ・長さ・静止画を取り出す。
 * 取り出せなければ、分かった分だけを返す。
 */
async function probeWithVideoElement(file: File): Promise<Meta> {
  const empty: Meta = { width: null, height: null, duration: null, poster: null }
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const once = (event: string, ms: number) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), ms)
      video.addEventListener(event, () => (clearTimeout(timer), resolve(true)), { once: true })
      video.addEventListener('error', () => (clearTimeout(timer), resolve(false)), { once: true })
    })
  try {
    video.src = url
    if (!(await once('loadedmetadata', 8000))) return empty
    const meta: Meta = { width: video.videoWidth || null, height: video.videoHeight || null, duration: Number.isFinite(video.duration) ? video.duration : null, poster: null }
    video.currentTime = Math.min(1, (meta.duration ?? 0) / 2)
    if (!(await once('seeked', 8000)) || !meta.width || !meta.height) return meta
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(POSTER_WIDTH, meta.width)
    canvas.height = Math.round((canvas.width * meta.height) / meta.width)
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    return { ...meta, poster: await canvasToPoster(canvas).catch(() => null) }
  } catch {
    return empty
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

/** 元の動画を、そのまま小分けで送る */
async function sendOriginal(file: File, options: Options): Promise<VideoUploadResult> {
  const { signal, onProgress } = options
  // 送れない大きさなら、何十分も送ったあとではなく、始める前に伝える
  if (file.size > MAX_UPLOAD_PARTS * PART_SIZE) throw new UploadError(TOO_LARGE)
  const meta = await probeWithVideoElement(file)
  signal.throwIfAborted()
  const target = await createUpload(file.name, signal)
  try {
    let sentBytes = 0
    const uploader = new PartUploader(target, {
      signal,
      onSent: (bytes) => {
        sentBytes += bytes
        onProgress?.({ phase: 'sending', ratio: sentBytes / file.size, sentBytes })
      },
    })
    onProgress?.({ phase: 'sending', ratio: 0, sentBytes: 0 })
    for (let offset = 0, partNumber = 1; offset < file.size; offset += PART_SIZE, partNumber++) {
      const bytes = new Uint8Array(await file.slice(offset, offset + PART_SIZE).arrayBuffer())
      await uploader.add({ partNumber, bytes })
    }
    await uploader.done()
    onProgress?.({ phase: 'finishing', ratio: 1, sentBytes })
    const { url } = await completeUpload(target, meta, signal)
    return { url, converted: false, bytes: file.size }
  } catch (err) {
    await abortUpload(target)
    throw err
  }
}

/** 読み込みの失敗。変換ライブラリを通ると理由が分からなくなるので、手元に控えておく */
type ReadState = { failure: UploadError | null }

/** 保存済みの動画を、URL から少しずつ読む */
function remoteSource(mb: typeof import('mediabunny'), url: string, state: ReadState) {
  return new mb.UrlSource(url, {
    // 動画は大きいので、ブラウザの控え（キャッシュ）には残さない
    requestInit: { cache: 'no-store' },
    fetchFn: async (input, init) => {
      const response = await fetch(input, init)
      // 保存先の一時的な不調は、通信の途切れと同じように、間隔をあけてやり直す
      if (response.status >= 500 || response.status === 429) throw new Error(`保存先の一時的な不調（${response.status}）`)
      if (response.status === 403 || response.status === 404) state.failure = new UploadError('元の動画が、保存先に見つかりませんでした。')
      return response
    },
    getRetryDelay: (attempts) => {
      if (attempts < 6) return Math.min(30, 2 ** attempts)
      state.failure = new UploadError('動画を読み込めませんでした。通信の状態を確かめて、もう一度お試しください。', { retryable: true })
      return null
    },
  })
}

/**
 * 変換しながら送る。変換できないと分かったら ConversionUnavailable を投げる
 * @param from 端末で選んだファイルか、保存済みの動画の URL
 */
async function convertAndSend(from: File | string, options: Options): Promise<VideoUploadResult> {
  const { signal, onProgress } = options
  const mb = await import('mediabunny')
  const reading: ReadState = { failure: null }
  const input = new mb.Input({ source: typeof from === 'string' ? remoteSource(mb, from, reading) : new mb.BlobSource(from), formats: mb.ALL_FORMATS })
  let target: UploadTarget | null = null
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => null)
    if (!track) throw new ConversionUnavailable('映像が見つかりません')
    const [duration, stats] = await Promise.all([input.computeDuration(), track.computePacketStats(120)])
    const plan: VideoPlan = planVideo({
      codec: track.codec,
      width: track.displayWidth,
      height: track.displayHeight,
      rotation: track.rotation,
      duration,
      bitrate: stats.averageBitrate,
      frameRate: stats.averagePacketRate,
    })
    if (plan.reencode) {
      const [canDecode, canEncode] = await Promise.all([
        track.canDecode(),
        mb.canEncodeVideo('avc', { width: plan.width, height: plan.height, bitrate: plan.bitrate }),
      ])
      if (!canDecode || !canEncode) throw new ConversionUnavailable('この端末では変換できません')
    }
    signal.throwIfAborted()

    // 再生前に表示する静止画（1秒目、短い動画なら真ん中）
    const poster = await (async () => {
      try {
        const sink = new mb.CanvasSink(track, { width: Math.min(POSTER_WIDTH, plan.width), fit: 'contain' })
        const frame = await sink.getCanvas(Math.min(1, duration / 2))
        return frame ? await canvasToPoster(frame.canvas) : null
      } catch {
        return null
      }
    })()

    target = await createUpload('video.mp4', signal)
    const assembler = new PartAssembler()
    let sentBytes = 0
    let convertRatio = 0
    let finished = false
    // 送信の失敗は、変換ライブラリを経由すると別の例外に包まれることがあるので、手元に控えておく
    let sendFailure: unknown = null
    const report = () => onProgress?.({ phase: finished ? 'sending' : 'converting', ratio: overallRatio(convertRatio, sentBytes, assembler.size, finished), sentBytes })
    const uploader = new PartUploader(target, {
      signal,
      onSent: (bytes) => {
        sentBytes += bytes
        report()
      },
    })
    const writable = new WritableStream({
      // 書き込みが終わるまで次を受け取らない（送信が追いつかないときは、変換のほうを待たせる）
      async write(chunk: { data: Uint8Array; position: number }) {
        const parts = assembler.write(chunk.data, chunk.position)
        try {
          for (const part of parts) await uploader.add(part)
        } catch (err) {
          sendFailure ??= err
          throw err
        }
      },
    })
    const output = new mb.Output({
      // 目次を先頭に置く（再生開始が速く、途中へ飛んでもすぐ再生できる）。場所だけ先に空けておき、最後に書き込む
      format: new mb.Mp4OutputFormat({ fastStart: 'reserve' }),
      target: new mb.StreamTarget(writable, { chunked: true, chunkSize: 4 * 1024 * 1024 }),
    })
    const conversion = await mb.Conversion.init({
      input,
      output,
      video: {
        codec: 'avc',
        width: plan.width,
        height: plan.height,
        fit: 'contain',
        bitrate: plan.bitrate,
        keyFrameInterval: 2,
        forceTranscode: plan.reencode,
        ...(plan.frameRate ? { frameRate: plan.frameRate } : {}),
      },
      // 音声は指定しない（＝元の音をそのまま使う）。作り直しを指定すると、対応していない端末で音が消える
      showWarnings: false,
    })
    if (!conversion.isValid) throw new ConversionUnavailable('変換の準備ができません')
    // 音の無い動画を、黙って作らない
    if (losesAudio(conversion.utilizedTracks, conversion.discardedTracks.map((discarded) => discarded.track))) {
      throw new ConversionUnavailable('音声を引き継げません')
    }
    // 準備の間に「やめる」を押されていたら、ここで止める
    signal.throwIfAborted()
    conversion.onProgress = (progress) => {
      convertRatio = progress
      report()
    }
    const onAbort = () => void conversion.cancel().catch(() => undefined)
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      report()
      await conversion.execute()
    } catch (err) {
      throw sendFailure ?? err
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
    signal.throwIfAborted()

    finished = true
    for (const part of assembler.finish()) await uploader.add(part)
    await uploader.done()
    onProgress?.({ phase: 'finishing', ratio: 1, sentBytes })
    const { url } = await completeUpload(target, { width: plan.width, height: plan.height, duration, poster }, signal)
    return { url, converted: true, bytes: assembler.size }
  } catch (err) {
    if (target) await abortUpload(target)
    throw reading.failure && !signal.aborted ? reading.failure : err
  } finally {
    input.dispose()
  }
}

/**
 * 動画を送る。まず変換して送ることを試し、変換できない端末・動画のときだけ元の動画をそのまま送る。
 * 通信の失敗や中止は、そのまま呼び出し元へ伝える（元の動画の送信に切り替えても同じ結果になるため）。
 */
export async function uploadVideo(file: File, uploadOptions: UploadOptions): Promise<VideoUploadResult> {
  const options = withElapsed(uploadOptions)
  options.onProgress?.({ phase: 'checking', ratio: 0, sentBytes: 0 })
  try {
    return await convertAndSend(file, options)
  } catch (err) {
    if (options.signal.aborted || err instanceof UploadError) throw err
    // 変換の途中で起きた、通信以外の失敗（対応していない形式・端末の制限など）は、元の動画を送って救う
    return sendOriginal(file, options)
  }
}

/**
 * 保存済みの動画を読み込み、軽い形に変換して、新しい動画として送る（元の動画には触らない）。
 * 新しく送るときと違い、変換できなければ何もしない（元の動画を送り直しても、軽くならないため）。
 */
export async function reconvertVideo(url: string, uploadOptions: UploadOptions): Promise<VideoUploadResult> {
  const options = withElapsed(uploadOptions)
  options.onProgress?.({ phase: 'checking', ratio: 0, sentBytes: 0 })
  try {
    return await convertAndSend(url, options)
  } catch (err) {
    if (options.signal.aborted || err instanceof UploadError) throw err
    throw new UploadError('この動画は、いまの端末では軽くできませんでした（元の動画は、これまでどおり再生できます）。パソコンの Chrome で試すと、うまくいくことがあります。')
  }
}
