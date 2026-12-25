// パートを保存先へ直接送る。同時に送る数を絞り、失敗したら間隔をあけてやり直す。
import { MAX_UPLOAD_PARTS } from '../media.logic'
import type { AssembledPart } from './part-assembler'
import { UploadError, signParts, type UploadTarget } from './upload-api'

export const TOO_LARGE = '動画が大きすぎます（変換後で 8GB まで）。短く分けてからお試しください。'

const CONCURRENCY = 3
const MAX_ATTEMPTS = 6
/** 送信用 URL をまとめて取る数 */
const SIGN_AHEAD = 8

type Options = {
  signal: AbortSignal
  /** 1パート送り終えるたびに呼ばれる */
  onSent?: (bytes: number) => void
  /** テスト用に差し替えられるようにする */
  wait?: (ms: number) => Promise<void>
  put?: (url: string, bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal) => Promise<number>
  sign?: (partNumbers: number[]) => Promise<Record<number, string>>
}

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function defaultPut(url: string, bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<number> {
  const response = await fetch(url, { method: 'PUT', body: bytes, signal })
  return response.status
}

export class PartUploader {
  private readonly inFlight = new Set<Promise<void>>()
  private readonly urls = new Map<number, string>()
  private failure: unknown = null
  private readonly wait: (ms: number) => Promise<void>
  private readonly put: NonNullable<Options['put']>
  private readonly sign: NonNullable<Options['sign']>

  constructor(
    target: UploadTarget,
    private readonly options: Options
  ) {
    this.wait = options.wait ?? defaultWait
    this.put = options.put ?? defaultPut
    this.sign = options.sign ?? ((numbers) => signParts(target, numbers, options.signal))
  }

  /**
   * パートを送信の列に入れる。同時送信数が上限に達している間は待つ
   * （＝変換側を待たせて、メモリにたまり続けないようにする）。
   */
  async add(part: AssembledPart): Promise<void> {
    if (this.failure) throw this.failure
    const task = this.send(part).catch((err) => {
      this.failure ??= err
    })
    this.inFlight.add(task)
    void task.finally(() => this.inFlight.delete(task))
    while (this.inFlight.size >= CONCURRENCY && !this.failure) await Promise.race(this.inFlight)
    if (this.failure) throw this.failure
  }

  /** 送信中のパートがすべて終わるのを待つ */
  async done(): Promise<void> {
    await Promise.all([...this.inFlight])
    if (this.failure) throw this.failure
  }

  private async urlFor(partNumber: number): Promise<string> {
    if (partNumber > MAX_UPLOAD_PARTS) throw new UploadError(TOO_LARGE)
    const cached = this.urls.get(partNumber)
    if (cached) return cached
    // 先の分もまとめて取る。上限を超える番号は頼まない（頼むと、まとめて断られる）
    const numbers = Array.from({ length: SIGN_AHEAD }, (_, i) => partNumber + i).filter((n) => n <= MAX_UPLOAD_PARTS && !this.urls.has(n))
    const signed = await this.sign(numbers)
    for (const [n, url] of Object.entries(signed)) this.urls.set(Number(n), url)
    const url = this.urls.get(partNumber)
    if (!url) throw new UploadError('アップロードの準備に失敗しました。')
    return url
  }

  private async send(part: AssembledPart): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      this.options.signal.throwIfAborted()
      try {
        const status = await this.put(await this.urlFor(part.partNumber), part.bytes, this.options.signal)
        if (status >= 200 && status < 300) {
          this.urls.delete(part.partNumber)
          this.options.onSent?.(part.bytes.length)
          return
        }
        throw new Error(`HTTP ${status}`)
      } catch (err) {
        if (this.options.signal.aborted) throw err
        // 「動画が大きすぎる」「権限がない」など、やり直しても変わらないものはそのまま伝える。
        // 送信用 URL を取る通信が切れただけ（retryable）なら、パートの送信と同じようにやり直す
        if (err instanceof UploadError && !err.retryable) throw err
        if (attempt >= MAX_ATTEMPTS) throw new UploadError('通信が不安定なため、送信できませんでした。電波のよい場所でもう一度お試しください。')
        // 送信用 URL の期限切れに備えて取り直す
        this.urls.delete(part.partNumber)
        await this.wait(Math.min(30_000, 1000 * 2 ** (attempt - 1)))
      }
    }
  }
}
