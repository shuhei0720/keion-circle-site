// アップロード用 API（/api/media/*）をブラウザから呼ぶ関数。

export class UploadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UploadError'
  }
}

export type UploadTarget = { key: string; uploadId: string }

async function call<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/media/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new UploadError('サーバーに接続できませんでした。通信の状態を確認してください。')
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!response.ok || !data) throw new UploadError(data?.error ?? 'アップロードの準備に失敗しました。')
  return data
}

export function createUpload(fileName: string, signal?: AbortSignal): Promise<UploadTarget> {
  return call<UploadTarget>({ action: 'create', fileName }, signal)
}

export async function signParts(target: UploadTarget, partNumbers: number[], signal?: AbortSignal): Promise<Record<number, string>> {
  return (await call<{ urls: Record<number, string> }>({ action: 'sign', ...target, partNumbers }, signal)).urls
}

export function completeUpload(
  target: UploadTarget,
  meta: { width: number | null; height: number | null; duration: number | null; poster: string | null },
  signal?: AbortSignal
): Promise<{ url: string }> {
  return call<{ url: string }>({ action: 'complete', ...target, ...meta }, signal)
}

/** 途中でやめたアップロードを片付ける。失敗しても利用者の操作は止めない */
export async function abortUpload(target: UploadTarget): Promise<void> {
  await call({ action: 'abort', ...target }).catch(() => undefined)
}

/** 写真を1枚保存して、公開 URL を返す */
export async function uploadImageBlob(blob: Blob, purpose: 'post' | 'avatar', signal?: AbortSignal): Promise<string> {
  const form = new FormData()
  form.set('purpose', purpose)
  form.set('file', blob, 'photo.jpg')
  let response: Response
  try {
    response = await fetch('/api/media/images', { method: 'POST', body: form, signal })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new UploadError('サーバーに接続できませんでした。通信の状態を確認してください。')
  }
  const data = (await response.json().catch(() => null)) as { url?: string; error?: string } | null
  if (!response.ok || !data?.url) throw new UploadError(data?.error ?? '写真を保存できませんでした。')
  return data.url
}
