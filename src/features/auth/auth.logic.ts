// 登録・ログインまわりの純粋関数。
import { ValidationError } from '@/lib/errors'

export const PASSWORD_MIN = 8
/** bcrypt が扱えるのは 72 バイトまで（それ以上は切り捨てられる） */
export const PASSWORD_MAX_BYTES = 72

/** 確認メールのリンクの有効時間 */
export const VERIFY_TOKEN_MS = 24 * 60 * 60 * 1000
/** パスワード再設定のリンクの有効時間 */
export const RESET_TOKEN_MS = 60 * 60 * 1000
/** 同じ宛先へメールを送り直せるまでの間隔 */
export const RESEND_INTERVAL_MS = 2 * 60 * 1000

const RESET_PREFIX = 'reset:'

export function parseEmail(raw: unknown): string {
  const email = typeof raw === 'string' ? raw.trim() : ''
  if (!email) throw new ValidationError('メールアドレスを入力してください')
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('メールアドレスの形が正しくありません')
  return email
}

export function parsePassword(raw: unknown): string {
  const password = typeof raw === 'string' ? raw : ''
  if (password.length < PASSWORD_MIN) throw new ValidationError(`パスワードは${PASSWORD_MIN}文字以上で入力してください`)
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) throw new ValidationError('パスワードが長すぎます（半角で72文字まで）')
  return password
}

export function parseSignUp(raw: { name: unknown; email: unknown; password: unknown; passwordConfirm: unknown }): { name: string; email: string; password: string } {
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!name) throw new ValidationError('名前を入力してください')
  if (name.length > 40) throw new ValidationError('名前は40文字以内で入力してください')
  const email = parseEmail(raw.email)
  const password = parsePassword(raw.password)
  if (raw.passwordConfirm !== password) throw new ValidationError('パスワード（確認）が一致しません')
  return { name, email, password }
}

/** パスワード再設定のトークンを保存するときの識別子 */
export function resetIdentifier(email: string): string {
  return `${RESET_PREFIX}${email}`
}

/**
 * 識別子から、パスワード再設定の対象のメールアドレスを取り出す。
 * メール確認用のトークン（接頭辞なし）は再設定には使えないので、null を返す。
 */
export function emailFromResetIdentifier(identifier: string): string | null {
  return identifier.startsWith(RESET_PREFIX) ? identifier.slice(RESET_PREFIX.length) || null : null
}

/** メール確認用のトークンの識別子か（パスワード再設定用のトークンを、メール確認に使わせない） */
export function isVerifyIdentifier(identifier: string): boolean {
  return !identifier.startsWith(RESET_PREFIX)
}

/**
 * 直前に送ったばかりかどうか。トークンの期限から、作った時刻を逆算して判定する。
 * @param expires いま保存されているトークンの期限
 * @param lifetimeMs そのトークンの有効時間
 */
export function sentRecently(expires: Date | null | undefined, lifetimeMs: number, now: Date): boolean {
  if (!expires) return false
  const createdAt = expires.getTime() - lifetimeMs
  return now.getTime() - createdAt < RESEND_INTERVAL_MS
}

/** ログイン後の戻り先。サイト内のパスだけを通す（外部サイトへ飛ばされないようにする） */
export function safeReturnPath(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/'
  // ログイン画面などへ戻すと、ログインできたのにログイン画面が出て分かりにくい
  if (raw.startsWith('/auth/')) return '/'
  return raw
}
