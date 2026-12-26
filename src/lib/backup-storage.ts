// バックアップの保存先（Cloudflare R2 の非公開バケット）への操作。動画の公開バケット（video-storage.ts）とは必ず分ける。
import { CreateBucketCommand, DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand, S3ServiceException } from '@aws-sdk/client-s3'
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { r2Client, R2_BUCKET_NAME } from '@/lib/r2'

/** 保存先の返事を待つ時間。関数ごと打ち切られる（60秒）前に失敗にして、知らせのメールを送れるようにする */
const TIMEOUT_MS = 15_000
const timeLimit = () => ({ abortSignal: AbortSignal.timeout(TIMEOUT_MS) })

/** 保存先のバケット。無ければ、はじめて保存するときに作る（R2 のバケットは、公開の設定をしない限り外から見えない） */
export const BACKUP_BUCKET = 'keion-backup'

/** バックアップをしてよい場所か。Vercel の確認用のサイト（プレビュー）の内容が、本番の分に混ざらないようにする */
export const isBackupPlace = (): boolean => !process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production'

function bucket(): string {
  if (!isBackupPlace()) throw new ValidationError('バックアップは、本番のサイトでだけ使えます')
  // 動画のバケットは、だれでも読める。メンバーの情報を置いてはいけない
  if (BACKUP_BUCKET === R2_BUCKET_NAME) throw new ValidationError(`動画のバケットが「${BACKUP_BUCKET}」になっています。動画のバケットは公開なので、バックアップを保存できません`)
  return BACKUP_BUCKET
}

const errorName = (err: unknown) => (err instanceof Error ? err.name : '')

/** 保存先の断り方を、直し方の分かる文面にする */
async function send<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    const name = errorName(err)
    if (name === 'AccessDenied') throw new ValidationError(`Cloudflare R2 の API トークンに、バケット「${BACKUP_BUCKET}」を作る、または使う許可がありません`)
    if (name === 'AbortError' || name === 'TimeoutError') throw new ValidationError('Cloudflare R2 から返事がありませんでした。時間をおいて、もう一度試してください')
    throw err
  }
}

async function createBucket(Bucket: string): Promise<void> {
  try {
    await r2Client.send(new CreateBucketCommand({ Bucket }), timeLimit())
    // はじめての保存でないのに出ていたら、バケットごと消えている
    log.warn('backup.createBucket', { bucket: Bucket })
  } catch (err) {
    // 409 は、同時に保存した別の処理が先に作っていたとき
    if (!(err instanceof S3ServiceException && err.$metadata.httpStatusCode === 409)) throw err
  }
}

export async function putBackup(key: string, body: Uint8Array): Promise<void> {
  const Bucket = bucket()
  const put = () => r2Client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: 'application/gzip' }), timeLimit())
  await send(async () => {
    try {
      await put()
    } catch (err) {
      if (errorName(err) !== 'NoSuchBucket') throw err
      await createBucket(Bucket)
      await put()
    }
  })
}

export async function listBackupObjects(prefix: string): Promise<{ key: string; size: number }[]> {
  const Bucket = bucket()
  const found: { key: string; size: number }[] = []
  let token: string | undefined
  do {
    const page = await send(() => r2Client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: token }), timeLimit())).catch((err: unknown) => {
      // まだ一度も保存していない
      if (errorName(err) === 'NoSuchBucket') return null
      throw err
    })
    if (!page) return []
    for (const object of page.Contents ?? []) if (object.Key) found.push({ key: object.Key, size: object.Size ?? 0 })
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
  return found
}

export async function deleteBackup(key: string): Promise<void> {
  const Bucket = bucket()
  await send(() => r2Client.send(new DeleteObjectCommand({ Bucket, Key: key }), timeLimit()))
}
