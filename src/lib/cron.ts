// 定時実行（Vercel Cron）からの呼び出しかを確かめる。
import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (value: string) => createHash('sha256').update(value).digest()

/** Vercel は、環境変数 CRON_SECRET の値を `Authorization: Bearer <値>` で送ってくる。未設定なら、だれからの呼び出しも受けない */
export function isCronRequest(authorization: string | null, secret = process.env.CRON_SECRET): boolean {
  if (!secret || !authorization) return false
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))
}
