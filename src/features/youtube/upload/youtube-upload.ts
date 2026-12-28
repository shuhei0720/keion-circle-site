// 動画を、ブラウザから YouTube へ直接送る（ブラウザ専用）。
//
// 元の動画を変換せずに、1回の通信でまとめて送る。途中で切れたら、YouTube に「どこまで届いたか」を
// 聞いて（サイトのサーバー経由）、続きから送る。
import { UploadError, isTemporary, withRetry } from '@/features/media/upload/upload-api'
import { readVideoSeconds } from '@/features/media/upload/video-length'
import type { VideoUploadProgress } from '@/features/media/upload/video-upload'
import { takePhotos } from '../thumbnail/take-photos'
import { fileProblem } from '../youtube.logic'

const UNSTABLE = '通信が不安定で送信できませんでした。電波のよい場所でやり直してください。'
const NOT_FINISHED = '送り終えましたが、YouTube の受け付けが終わりません。しばらくしてから「動画の管理」を開いて確かめてください。'
const GONE = '送信の期限が切れました。もう一度選び直してください。'

/** 1バイトも進まないまま、これだけ失敗が続いたらあきらめる */
const MAX_FAILURES = 8
/** これだけ進みが無ければ、切れたとみなして送り直す */
const STALL_MS = 60_000
/** 動画を送り終えたあと、サムネ用の写真を渡し終わるのを待つ長さ */
const PHOTOS_MS = 45_000

type State = { state: 'sending'; next: number } | { state: 'done'; videoId: string } | { state: 'gone' }

/** 送った結果。lost は、応答が読めなかった・通信が切れた（どこまで届いたか聞き直す） */
export type SendResult = { kind: 'done'; videoId: string } | { kind: 'gone' } | { kind: 'lost' }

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
  const giveUp = () => new UploadError(from < size ? UNSTABLE : NOT_FINISHED)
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
    await waitLonger(failures)
  }
  onProgress('finishing', size)
  return (await transport.register(videoId, signal)).url
}

/** サイトの受け口（/api/youtube/uploads）を呼ぶ。通信の途切れなどは、間をあけてやり直す */
export async function callUploads<T>(body: Record<string, unknown>, signal: AbortSignal, attempts = 6): Promise<T> {
  return withRetry(
    async () => {
      let response: Response
      try {
        response = await fetch('/api/youtube/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
      } catch (err) {
        if (signal.aborted) throw err
        throw new UploadError('サーバーに接続できませんでした。通信状態を確認してください。', { retryable: true })
      }
      const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null
      if (!response.ok || !data) throw new UploadError(data?.error ?? '送信の準備に失敗しました。', { retryable: isTemporary(response.status) })
      return data
    },
    { signal, attempts }
  )
}

/** from から最後までを1回で送る。進み具合を知るために、fetch ではなく XMLHttpRequest を使う */
function sendRest(file: File, uploadUrl: string, from: number, signal: AbortSignal, onSent: (bytes: number) => void): Promise<SendResult> {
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
    if (from > 0) xhr.setRequestHeader('Content-Range', `bytes ${from}-${file.size - 1}/${file.size}`)
    watch()
    xhr.send(from > 0 ? file.slice(from, file.size, file.type) : file)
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
      send: (uploadUrl, from, s, onSent) => sendRest(file, uploadUrl, from, s, onSent),
      check: (uploadUrl, s) => callUploads({ action: 'check', uploadUrl, size: file.size }, s),
      // 上げた直後は、YouTube の一覧に出るまで時間がかかることがある。2分ほど待つ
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
