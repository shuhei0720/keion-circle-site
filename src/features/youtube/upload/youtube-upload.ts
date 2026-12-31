// 動画を、ブラウザから YouTube へ直接送る（ブラウザ専用）。
//
// 元の動画を変換せずに、1回の通信でまとめて送る。途中で切れたら、YouTube に「どこまで届いたか」を
// 聞いて（サイトのサーバー経由）、続きから送る。
// 通知を受け取る仕組みが入っている端末では、少しずつメモリに読んで、何回かに分けて送る（下の hasServiceWorker）。
import { UploadError, isTemporary, withRetry } from '@/features/media/upload/upload-api'
import { readVideoSeconds } from '@/features/media/upload/video-length'
import type { VideoUploadProgress } from '@/features/media/upload/video-upload'
import { takePhotos } from '../thumbnail/take-photos'
import { UPLOAD_NOT_FINISHED, fileProblem } from '../youtube.logic'

const UNSTABLE = '通信が不安定で送信できませんでした。電波のよい場所でやり直してください。'
const GONE = '送信の期限が切れました。もう一度選び直してください。'
const UNREADABLE = '動画を読み込めませんでした。もう一度選び直してください。'

/** ログインしていないと、これだけ続けて言われたらあきらめる */
const MAX_REFUSALS = 3
/** 1バイトも進まないまま、これだけ失敗が続いたらあきらめる */
const MAX_FAILURES = 8
/** これだけ進みが無ければ、切れたとみなして送り直す */
const STALL_MS = 60_000
/** 動画を送り終えたあと、サムネ用の写真を渡し終わるのを待つ長さ */
const PHOTOS_MS = 45_000
/** 分けて送るときの、1回の大きさ。YouTube は 256KiB の倍数を求める */
const PIECE_SIZE = 32 * 1024 * 1024

type State = { state: 'sending'; next: number } | { state: 'done'; videoId: string } | { state: 'gone' }

/** 送った結果。more は、受け取ったが続きがある。lost は、応答が読めなかった・通信が切れた。どちらも、どこまで届いたか聞く */
export type SendResult = { kind: 'done'; videoId: string } | { kind: 'gone' } | { kind: 'more' } | { kind: 'lost' }

export type Transport = {
  start: (signal: AbortSignal) => Promise<{ uploadUrl: string }>
  send: (uploadUrl: string, from: number, signal: AbortSignal, onSent: (bytes: number) => void) => Promise<SendResult>
  check: (uploadUrl: string, signal: AbortSignal) => Promise<State>
  register: (videoId: string, signal: AbortSignal) => Promise<{ url: string }>
  wait: (ms: number) => Promise<void>
}

/** 送る手順。通信の中身（transport）を差し替えて試せるように、手順だけを分けてある */
export async function runUpload(size: number, transport: Transport, signal: AbortSignal, onProgress: (phase: VideoUploadProgress['phase'], sentBytes: number) => void): Promise<string> {
  onProgress('checking', 0)
  const { uploadUrl } = await transport.start(signal)
  let from = 0
  let failures = 0
  const waitLonger = (count: number) => transport.wait(Math.min(30_000, 1000 * 2 ** count))
  // 全部届いたと分かっているなら、選び直させない（同じ動画が2本になる）
  const giveUp = () => new UploadError(from < size ? UNSTABLE : UPLOAD_NOT_FINISHED)
  // どこまで届いたか。圏外が続いて聞けない間は、分かるまで待つ（分からないまま送ると、届いた分まで送り直してしまう）
  // 聞けなかった回数は、送れなかった回数と分けて数える（圏外から戻った直後に、送らずにあきらめないため）
  const locate = async (): Promise<State> => {
    for (let count = 1; ; count += 1) {
      signal.throwIfAborted()
      try {
        return await transport.check(uploadUrl, signal)
      } catch (err) {
        if (signal.aborted || !(err instanceof UploadError) || !err.retryable) throw err
        if (count >= MAX_FAILURES) throw giveUp()
        await waitLonger(count)
      }
    }
  }
  let videoId: string | null = null
  while (videoId === null) {
    signal.throwIfAborted()
    onProgress('sending', from)
    const start = from
    // 全部届いているのに終わっていないときは、送るものが無い。終わるのを待って聞き直す
    const result: SendResult = start < size ? await transport.send(uploadUrl, start, signal, (bytes) => onProgress('sending', start + bytes)) : { kind: 'lost' }
    if (result.kind === 'gone') throw new UploadError(GONE)
    if (result.kind === 'done') {
      videoId = result.videoId
      break
    }
    const state = await locate()
    if (state.state === 'gone') throw new UploadError(GONE)
    if (state.state === 'done') {
      videoId = state.videoId
      break
    }
    from = Math.min(state.next, size)
    failures = from > start ? 0 : failures + 1
    if (failures >= MAX_FAILURES) throw giveUp()
    // 分けて送っていて、届いているなら、待たずに続きを送る
    if (result.kind !== 'more' || failures > 0) await waitLonger(failures)
  }
  onProgress('finishing', size)
  try {
    return (await transport.register(videoId, signal)).url
  } catch (err) {
    // 動画はもう YouTube にある。やり直しても記録できなかったときも、選び直させない（同じ動画が2本になる）
    if (!signal.aborted && err instanceof UploadError && err.retryable) throw new UploadError(UPLOAD_NOT_FINISHED)
    throw err
  }
}

/**
 * サイトの受け口（/api/youtube/uploads）を呼ぶ。通信の途切れなどは、間をあけてやり直す。
 * サイトは、データベースが一瞬つながらないだけでも「ログインしていない」と答える（src/lib/session.ts）。長い動画では100回ほど呼ぶので、1回では止めない
 */
export async function callUploads<T>(body: Record<string, unknown>, signal: AbortSignal, attempts = 6): Promise<T> {
  let refusals = 0
  return withRetry(
    async () => {
      let response: Response
      try {
        response = await fetch('/api/youtube/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
      } catch (err) {
        if (signal.aborted) throw err
        refusals = 0
        throw new UploadError('サーバーに接続できませんでした。通信状態を確認してください。', { retryable: true })
      }
      const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null
      refusals = response.status === 401 ? refusals + 1 : 0
      // 「できた」という応答の中身が、途中で切れて読めなかったときも、やり直す（サーバーでは済んでいる。あきらめると、選び直しを誘う）
      const retryable = response.status === 401 ? refusals < MAX_REFUSALS : isTemporary(response.status) || response.ok
      if (!response.ok || !data) throw new UploadError(data?.error ?? '送信の準備に失敗しました。', { retryable })
      return data
    },
    { signal, attempts }
  )
}

/**
 * 通知を受け取る仕組み（public/sw.js）が動いている画面か。
 * 動いていると、Safari は選んだファイルを空のまま送ることがある（iOS 26.5.2 などで報告。WebKit の不具合 319985）。メモリに読んだものは送れる
 */
const hasServiceWorker = () => Boolean(navigator.serviceWorker?.controller)

/** from から end の手前までを、メモリに読む。読み終わらないまま止まったら、切って読み直す */
function readPiece(file: File, from: number, end: number, signal: AbortSignal): Promise<ArrayBuffer> {
  return withRetry(
    async () => {
      const bytes = await new Promise<ArrayBuffer | null>((resolve) => {
        const stop = () => resolve(null)
        const timer = setTimeout(stop, STALL_MS)
        signal.addEventListener('abort', stop, { once: true })
        void file
          .slice(from, end)
          .arrayBuffer()
          .then(resolve, stop)
          .finally(() => {
            clearTimeout(timer)
            signal.removeEventListener('abort', stop)
          })
      })
      signal.throwIfAborted()
      if (bytes?.byteLength !== end - from) throw new UploadError(UNREADABLE, { retryable: true })
      return bytes
    },
    { signal, attempts: 3 }
  )
}

/** from から送る。ふつうは最後までを1回で送る。進み具合を知るために、fetch ではなく XMLHttpRequest を使う */
async function sendFrom(file: File, uploadUrl: string, from: number, signal: AbortSignal, onSent: (bytes: number) => void): Promise<SendResult> {
  const inPieces = hasServiceWorker()
  const end = inPieces ? Math.min(from + PIECE_SIZE, file.size) : file.size
  const piece = inPieces ? await readPiece(file, from, end, signal) : null
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    let timer: ReturnType<typeof setTimeout> | undefined
    const watch = () => {
      clearTimeout(timer)
      timer = setTimeout(() => xhr.abort(), STALL_MS)
    }
    const finish = (result: SendResult) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      resolve(result)
    }
    const cancel = () => xhr.abort()
    signal.addEventListener('abort', cancel, { once: true })
    xhr.upload.onprogress = (event) => {
      watch()
      onSent(event.loaded)
    }
    // 送り終えてから応答が返るまでも、しばらくかかることがある
    xhr.upload.onload = watch
    xhr.onload = () => {
      if (xhr.status === 404 || xhr.status === 410) return finish({ kind: 'gone' })
      if (xhr.status === 308) return finish({ kind: 'more' })
      if (xhr.status !== 200 && xhr.status !== 201) return finish({ kind: 'lost' })
      try {
        const { id } = JSON.parse(xhr.responseText) as { id?: unknown }
        finish(typeof id === 'string' ? { kind: 'done', videoId: id } : { kind: 'lost' })
      } catch {
        finish({ kind: 'lost' })
      }
    }
    xhr.onerror = xhr.onabort = () => finish({ kind: 'lost' })
    xhr.open('PUT', uploadUrl)
    if (from > 0 || end < file.size) xhr.setRequestHeader('Content-Range', `bytes ${from}-${end - 1}/${file.size}`)
    // メモリに読んだものには、ファイルのような種類の印が無い
    if (piece && file.type) xhr.setRequestHeader('Content-Type', file.type)
    watch()
    xhr.send(piece ?? (from > 0 ? file.slice(from, file.size, file.type) : file))
  })
}

/** 動画を1本、YouTube の限定公開に上げる。返すのは、活動報告に付ける YouTube の URL */
export async function uploadToYouTube(file: File, { signal, onProgress }: { signal: AbortSignal; onProgress?: (progress: VideoUploadProgress) => void }): Promise<{ url: string; bytes: number }> {
  const problem = fileProblem(file.size)
  if (problem) throw new UploadError(problem)
  const startedAt = Date.now()
  // 送っている間に、サムネ用の写真を取っておく
  const extra = new AbortController()
  signal.addEventListener('abort', () => extra.abort())
  const taken = takePhotos(file, { signal: extra.signal }).catch(() => null)
  let uploaded = ''
  const url = await runUpload(
    file.size,
    {
      start: async (s) => callUploads({ action: 'start', name: file.name, size: file.size, type: file.type, seconds: await readVideoSeconds(file) }, s),
      send: (uploadUrl, from, s, onSent) => sendFrom(file, uploadUrl, from, s, onSent),
      check: (uploadUrl, s) => callUploads({ action: 'check', uploadUrl, size: file.size }, s),
      // 上げた直後は、YouTube の一覧に出て、目印のタグが付くまで、時間がかかることがある。2分ほど待つ
      register: (videoId, s) => {
        uploaded = videoId
        return callUploads({ action: 'register', videoId }, s, 9)
      },
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    signal,
    (phase, sentBytes) => onProgress?.({ phase, ratio: sentBytes / file.size, sentBytes, elapsed: (Date.now() - startedAt) / 1000 })
  ).catch((err) => {
    extra.abort()
    throw err
  })
  // 動画はもう上がっている。写真を渡せなくても失敗にしない（あとで、YouTube が作ったコマから取る）
  const timer = setTimeout(() => extra.abort(), PHOTOS_MS)
  const photos = await taken
  if (photos) await callUploads({ action: 'photos', videoId: uploaded, ...photos }, extra.signal, 3).catch(() => {})
  clearTimeout(timer)
  return { url, bytes: file.size }
}
