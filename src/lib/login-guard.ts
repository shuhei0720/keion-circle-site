// ログインの連続失敗を止める（パスワードの総当たりを防ぐ）。
import { clearRateLimit, countRateLimit, isRateLimited, rateLimitKey } from '@/lib/rate-limit'

/** 失敗を数える期間 */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000
/** 同じ接続元から、同じメールアドレスへの失敗の上限 */
export const LOGIN_FAILURES_PER_ACCOUNT = 10
/** 同じ接続元からの失敗の上限（メールアドレスを次々に変える攻撃を止める） */
export const LOGIN_FAILURES_PER_ADDRESS = 50

const UNKNOWN = 'unknown'

/**
 * ログインしたあとに、パスワードが変えられていないか。
 * 変えられていたら、そのログインは無効にする（パスワードを盗まれた人が再設定したときに、盗んだ側のログインも切れるように）。
 * @param passwordChangedAt いまの「パスワードを変えた日時」（変えたことが無ければ null）
 * @param signedInWith ログインした時点での、その日時（ミリ秒）。以前のバージョンで発行されたログインには入っていない
 */
export function isLoginStillValid(passwordChangedAt: Date | null | undefined, signedInWith: unknown): boolean {
  const changedAt = passwordChangedAt?.getTime() ?? 0
  return changedAt <= (typeof signedInWith === 'number' ? signedInWith : 0)
}

/** 接続元の IP アドレス。Vercel が付ける x-forwarded-for（利用者は書き換えられない）の先頭を使う */
export function clientAddress(headers: Headers): string {
  return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip')?.trim() || UNKNOWN
}

/** 接続元が分かっているか。分からない環境では全員が同じ接続元に見えるので、接続元ごとの制限は掛けない */
export const isKnownAddress = (address: string) => address !== UNKNOWN

function limits(email: string, address: string): { key: string; limit: number }[] {
  const perAccount = { key: rateLimitKey('login', email.trim().toLowerCase(), address), limit: LOGIN_FAILURES_PER_ACCOUNT }
  if (!isKnownAddress(address)) return [perAccount]
  return [perAccount, { key: rateLimitKey('login-from', address), limit: LOGIN_FAILURES_PER_ADDRESS }]
}

/** いま、このメールアドレスへのログインを止めているか */
export function isLoginBlocked(email: string, address: string, now: Date): Promise<boolean> {
  return isRateLimited(limits(email, address), now)
}

export function recordLoginFailure(email: string, address: string, now: Date): Promise<void> {
  return countRateLimit(limits(email, address).map((l) => l.key), LOGIN_WINDOW_MS, now)
}

/** ログインできたら、そのメールアドレスへの失敗の数をゼロに戻す（接続元だけの数は戻さない） */
export function clearLoginFailures(email: string, address: string): Promise<void> {
  return clearRateLimit([limits(email, address)[0].key])
}
