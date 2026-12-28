// 動画の保存先（Cloudflare R2）への操作。大きな動画は小分け（マルチパート）で送る。
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { r2Client, R2_BUCKET_NAME } from '@/lib/r2'
import { videoPublicBase } from '@/lib/storage-urls'

/** 署名付き URL の有効時間（秒）。回線が遅くても1パートを送り終えられる長さにする */
const SIGNED_URL_SECONDS = 60 * 60

type StoredPart = { partNumber: number; etag: string; size: number }

/** 保存キーから公開 URL を作る */
export function videoUrlOf(key: string): string {
  return `${videoPublicBase()}/${key}`
}

/** 公開 URL から保存キーを取り出す。自分の保存先の URL でなければ null */
export function videoKeyOf(url: string): string | null {
  const base = videoPublicBase()
  if (!base || !url.startsWith(`${base}/`)) return null
  const key = url.slice(base.length + 1)
  return key && !key.includes('..') && !key.includes('?') && !key.includes('#') ? key : null
}

export async function startMultipartUpload(key: string, contentType: string): Promise<string> {
  const result = await r2Client.send(new CreateMultipartUploadCommand({ Bucket: R2_BUCKET_NAME, Key: key, ContentType: contentType }))
  if (!result.UploadId) throw new Error('アップロードを開始できませんでした')
  return result.UploadId
}

/** ブラウザが1パートを直接送るための URL を作る */
export function signPartUrl(key: string, uploadId: string, partNumber: number): Promise<string> {
  return getSignedUrl(r2Client, new UploadPartCommand({ Bucket: R2_BUCKET_NAME, Key: key, UploadId: uploadId, PartNumber: partNumber }), {
    expiresIn: SIGNED_URL_SECONDS,
  })
}

/** 送信済みのパートを、番号順にすべて返す */
export async function listUploadedParts(key: string, uploadId: string): Promise<StoredPart[]> {
  const parts: StoredPart[] = []
  let marker: string | undefined
  do {
    const page = await r2Client.send(new ListPartsCommand({ Bucket: R2_BUCKET_NAME, Key: key, UploadId: uploadId, PartNumberMarker: marker }))
    for (const part of page.Parts ?? []) {
      if (part.PartNumber && part.ETag) parts.push({ partNumber: part.PartNumber, etag: part.ETag, size: part.Size ?? 0 })
    }
    marker = page.IsTruncated ? page.NextPartNumberMarker : undefined
  } while (marker)
  return parts.sort((a, b) => a.partNumber - b.partNumber)
}

/** 「その小分けアップロードは存在しない」という保存先のエラーか（すでにまとめ終えた・中止した・期限が切れた） */
export function isMissingUpload(err: unknown): boolean {
  return err instanceof Error && (err.name === 'NoSuchUpload' || (err as { Code?: string }).Code === 'NoSuchUpload')
}

/** 保存済みの動画の大きさ（バイト）。無ければ null */
export async function findVideoObjectSize(key: string): Promise<number | null> {
  try {
    const head = await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }))
    return head.ContentLength ?? 0
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    if (status === 404 || (err instanceof Error && (err.name === 'NotFound' || err.name === 'NoSuchKey'))) return null
    throw err
  }
}

export async function finishMultipartUpload(key: string, uploadId: string, parts: StoredPart[]): Promise<void> {
  await r2Client.send(
    new CompleteMultipartUploadCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((part) => ({ PartNumber: part.partNumber, ETag: part.etag })) },
    })
  )
}

export async function abortMultipartUpload(key: string, uploadId: string): Promise<void> {
  await r2Client.send(new AbortMultipartUploadCommand({ Bucket: R2_BUCKET_NAME, Key: key, UploadId: uploadId }))
}

export async function putVideoObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  await r2Client.send(new PutObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, Body: body, ContentType: contentType }))
}

export async function deleteVideoObject(key: string): Promise<void> {
  await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }))
}

/** 小さいもの（サムネの写真など）を、まるごと読む */
export async function readVideoObject(key: string): Promise<Uint8Array> {
  const { Body } = await r2Client.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }))
  if (!Body) throw new Error('保存先から読み込めませんでした')
  return Body.transformToByteArray()
}

/** 動画の一部分（start から end の手前まで）を読む */
export async function readVideoRange(key: string, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  const { Body } = await r2Client.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, Range: `bytes=${start}-${end - 1}` }))
  const bytes = new Uint8Array((await Body?.transformToByteArray()) ?? [])
  if (bytes.byteLength !== end - start) throw new Error('動画を読み込めませんでした')
  return bytes
}

/** 保存用にダウンロードさせる URL（短時間だけ有効） */
export function signDownloadUrl(key: string, fileName: string): Promise<string> {
  return getSignedUrl(
    r2Client,
    new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, ResponseContentDisposition: `attachment; filename="${fileName.replace(/[^\w.-]/g, '_')}"` }),
    { expiresIn: 10 * 60 }
  )
}
