// 以前のサイトで送った動画（変換していない・登録情報が無い）と同じ状態を作る。
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { withDatabase } from './database'

/** 動画を保存先（ローカルの代役）にそのまま置く。動画の URL を返す */
async function putVideo(file: string, extension: string, type: string): Promise<string> {
  const endpoint = process.env.R2_ENDPOINT ?? ''
  if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(endpoint)) throw new Error('動画の保存先がローカルではありません')
  // 名前も以前の形にする（乱数が短く、拡張子が大文字のこともある）
  const key = `videos/${Date.now()}-${randomBytes(3).toString('hex')}.${extension}`
  const s3 = new S3Client({
    region: 'auto',
    endpoint,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '', secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '' },
  })
  await s3.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, Body: readFileSync(file), ContentType: type }))
  return `${process.env.NEXT_PUBLIC_R2_PUBLIC_URL}/${key}`
}

/** 保存先に置いた動画を、題名で選んだ活動報告に付ける。動画の URL を返す */
export async function attachOldVideo(postTitle: string, file: string): Promise<string> {
  const url = await putVideo(file, 'MOV', 'video/quicktime')
  const { count } = await withDatabase((prisma) => prisma.post.updateMany({ where: { title: postTitle }, data: { videoUrls: [url] } }))
  if (count !== 1) throw new Error(`活動報告が見つかりません: ${postTitle}`)
  return url
}

/** YouTube の動画を、保存先から移したもの（元の動画がまだ残っている）と同じ状態にする。元の動画の URL を返す */
export async function keepOriginal(videoId: string, file: string): Promise<string> {
  const sourceUrl = await putVideo(file, 'webm', 'video/webm')
  await withDatabase((prisma) => prisma.youTubeVideo.update({ where: { id: videoId }, data: { sourceUrl } }))
  return sourceUrl
}
