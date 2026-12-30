// アップロード用 API（/api/media/*）をブラウザから呼ぶ関数。

export class UploadError extends Error {
  /** 時間をおいてやり直せば通るかもしれない失敗か（通信の途切れ・サーバーの一時的な不調） */
  readonly retryable: boolean

  constructor(message: string, options: { retryable?: boolean } = {}) {
    super(message)
    this.name = 'UploadError'
    this.retryable = options.retryable ?? false
  }
}

export type UploadTarget = { key: string; uploadId: string }

/** サーバーの一時的な不調を表す応答か（やり直す価値がある） */
export const isTemporary = (status: number) => status >= 500 || status === 408 || status === 429

const CONNECTION_LOST = 'サーバーに接続できませんでした。通信状態を確認してください。'

type RetryOptions = { signal?: AbortSignal; attempts?: number; wait?: (ms: number) => Promise<void> }

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * 通信の途切れなど、やり直せる失敗のときだけ、間隔をあけてやり直す。
 * 長い動画は送り終えるまでに何十分もかかるので、最後の1回の通信が切れただけで全部をやり直させない。
 */
export async function withRetry<T>(run: () => Promise<T>, { signal, attempts = 5, wait = defaultWait }: RetryOptions = {}): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted()
    try {
      return await run()
    } catch (err) {
      if (signal?.aborted || !(err instanceof UploadError) || !err.retryable || attempt >= attempts) throw err
      await wait(Math.min(30_000, 1000 * 2 ** (attempt - 1)))
    }
  }
}

async function call<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/media/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new UploadError(CONNECTION_LOST, { retryable: true })
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!response.ok || !data) throw new UploadError(data?.error ?? 'アップロードの準備に失敗しました。', { retryable: isTemporary(response.status) })
  return data
}

export function createUpload(fileName: string, signal?: AbortSignal): Promise<UploadTarget> {
  return withRetry(() => call<UploadTarget>({ action: 'create', fileName }, signal), { signal })
}

/** パートの送信用 URL を取る。やり直しは呼び出し側（part-uploader）が、パートの送信とまとめて行う */
export async function signParts(target: UploadTarget, partNumbers: number[], signal?: AbortSignal): Promise<Record<number, string>> {
  return (await call<{ urls: Record<number, string> }>({ action: 'sign', ...target, partNumbers }, signal)).urls
}

/**
 * 送り終えたパートを、1つの動画にまとめる。
 * 応答が届かなかったときはやり直す（サーバー側は、すでにまとめ終えていたら同じ結果を返す）。
 */
export function completeUpload(
  target: UploadTarget,
  meta: { width: number | null; height: number | null; duration: number | null; poster: string | null },
  signal?: AbortSignal
): Promise<{ url: string }> {
  return withRetry(() => call<{ url: string }>({ action: 'complete', ...target, ...meta }, signal), { signal })
}

/** 途中でやめたアップロードを片付ける。失敗しても利用者の操作は止めない */
export async function abortUpload(target: UploadTarget): Promise<void> {
  await call({ action: 'abort', ...target }).catch(() => undefined)
}

/** 写真を1枚保存して、公開 URL を返す */
export function uploadImageBlob(blob: Blob, purpose: 'post' | 'avatar', signal?: AbortSignal): Promise<string> {
  // 送り終わるまで持っておく。WebKit（Safari の中身）は、通信が待たされている間に、使い終わったと見た中身を片付けて、写真を空で送る
  const form = new FormData()
  form.set('purpose', purpose)
  form.set('file', blob, 'photo.jpg')
  return withRetry(
    async () => {
      let response: Response
      try {
        response = await fetch('/api/media/images', { method: 'POST', body: form, signal })
      } catch (err) {
        if (signal?.aborted) throw err
        throw new UploadError(CONNECTION_LOST, { retryable: true })
      }
      const data = (await response.json().catch(() => null)) as { url?: string; error?: string } | null
      if (!response.ok || !data?.url) throw new UploadError(data?.error ?? '写真を保存できませんでした。', { retryable: isTemporary(response.status) })
      return data.url
    },
    { signal, attempts: 3 }
  )
}
