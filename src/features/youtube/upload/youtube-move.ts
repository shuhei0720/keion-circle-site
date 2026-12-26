// サイトに保存した動画を YouTube へ移す手順の、画面側（ブラウザ専用）。
// 動画のデータはブラウザを通らない。サーバーに「少し送って」と繰り返し頼み、進み具合を受け取る。
import { UploadError } from '@/features/media/upload/upload-api'
import type { VideoUploadProgress } from '@/features/media/upload/video-upload'
import type { MoveStep } from '../youtube.types'
import { callUploads } from './youtube-upload'

const STUCK = 'YouTube への送信が進みません。しばらくしてからやり直してください。'

/** 1バイトも進まないまま、これだけ続いたらあきらめる */
const MAX_STUCK = 8
/** 送信用 URL が期限切れになったとき、はじめから送り直す回数 */
const MAX_RESTARTS = 2

type Transport = { step: (uploadUrl: string | null) => Promise<MoveStep>; wait: (ms: number) => Promise<void> }

/** 終わるまで頼み続ける。通信の中身（transport）を差し替えて試せるように、手順だけを分けてある */
export async function runMove({ step, wait }: Transport, signal: AbortSignal, onProgress: (sent: number, size: number) => void): Promise<void> {
  let uploadUrl: string | null = null
  let sent = 0
  let stuck = 0
  let restarts = 0
  for (;;) {
    signal.throwIfAborted()
    const result: MoveStep = await step(uploadUrl)
    if (result.state === 'done') return
    if (result.state === 'gone') {
      restarts += 1
      if (restarts > MAX_RESTARTS) throw new UploadError(STUCK)
      uploadUrl = null
      sent = 0
      continue
    }
    onProgress(result.sent, result.size)
    stuck = uploadUrl === null || result.sent > sent ? 0 : stuck + 1
    if (stuck >= MAX_STUCK) throw new UploadError(STUCK)
    if (stuck > 0) await wait(Math.min(30_000, 1000 * 2 ** stuck))
    uploadUrl = result.uploadUrl
    sent = result.sent
  }
}

/** 動画を1本、サイトの保存先から YouTube へ移す */
export async function moveToYouTube(url: string, { signal, onProgress }: { signal: AbortSignal; onProgress: (progress: VideoUploadProgress) => void }): Promise<void> {
  const startedAt = Date.now()
  await runMove(
    {
      step: (uploadUrl) => callUploads({ action: 'move', url, uploadUrl }, signal),
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    signal,
    (sentBytes, size) => onProgress({ phase: sentBytes < size ? 'sending' : 'finishing', ratio: sentBytes / size, sentBytes, elapsed: (Date.now() - startedAt) / 1000 })
  )
}
