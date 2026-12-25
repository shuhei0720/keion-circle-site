import { S3Client } from '@aws-sdk/client-s3'

/**
 * Cloudflare R2 クライアント（S3 互換 API）。
 * R2_ENDPOINT を指定すると接続先を差し替えられる（ローカル開発では scripts/dev-storage.js を指す）。
 */
const endpointOverride = process.env.R2_ENDPOINT

export const r2Client = new S3Client({
  region: 'auto', // R2 は 'auto' を使う
  endpoint: endpointOverride || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  forcePathStyle: Boolean(endpointOverride),
  // チェックサムは、必須の操作でだけ付ける。
  // 既定のままだと、署名つき URL に「空データのチェックサム」が埋め込まれ、ブラウザから送る中身と合わなくなる
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
})

export const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME!
export const R2_PUBLIC_URL = process.env.NEXT_PUBLIC_R2_PUBLIC_URL!
