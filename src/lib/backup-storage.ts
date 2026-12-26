// バックアップの保存先（Cloudflare R2 の非公開バケット）への操作。動画の公開バケット（video-storage.ts）とは必ず分ける。
import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3'
import { ValidationError } from '@/lib/errors'
import { r2Client, R2_BUCKET_NAME } from '@/lib/r2'

/** 保存先の返事を待つ時間。関数ごと打ち切られる（60秒）前に失敗にして、知らせのメールを送れるようにする */
const TIMEOUT_MS = 15_000
const timeLimit = () => ({ abortSignal: AbortSignal.timeout(TIMEOUT_MS) })

/** 保存先が設定されているか。設定されていなければ、この機能だけを止める */
export function isBackupConfigured(): boolean {
  return Boolean(process.env.BACKUP_BUCKET_NAME && process.env.CRON_SECRET)
}

function bucket(): string {
  const name = process.env.BACKUP_BUCKET_NAME
  if (!name) throw new ValidationError('バックアップの保存先が設定されていません')
  // 動画のバケットは、だれでも読める。メンバーの情報を置いてはいけない
  if (name === R2_BUCKET_NAME) throw new ValidationError('BACKUP_BUCKET_NAME が、動画のバケットと同じ名前です。動画のバケットは公開なので、別の非公開バケットを作ってください')
  return name
}

/** 保存先の断り方を、直し方の分かる文面にする */
async function send<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    if (name === 'NoSuchBucket') throw new ValidationError(`Cloudflare R2 に「${process.env.BACKUP_BUCKET_NAME}」というバケットが見つかりません`)
    if (name === 'AccessDenied') throw new ValidationError('Cloudflare R2 の API トークンに、バックアップ用のバケットを使う許可がありません')
    if (name === 'AbortError' || name === 'TimeoutError') throw new ValidationError('Cloudflare R2 から返事がありませんでした。時間をおいて、もう一度試してください')
    throw err
  }
}

export async function putBackup(key: string, body: Uint8Array): Promise<void> {
  const Bucket = bucket()
  await send(() => r2Client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: 'application/gzip' }), timeLimit()))
}

export async function listBackupObjects(prefix: string): Promise<{ key: string; size: number }[]> {
  const Bucket = bucket()
  const found: { key: string; size: number }[] = []
  let token: string | undefined
  do {
    const page = await send(() => r2Client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: token }), timeLimit()))
    for (const object of page.Contents ?? []) if (object.Key) found.push({ key: object.Key, size: object.Size ?? 0 })
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
  return found
}

export async function deleteBackup(key: string): Promise<void> {
  const Bucket = bucket()
  await send(() => r2Client.send(new DeleteObjectCommand({ Bucket, Key: key }), timeLimit()))
}
