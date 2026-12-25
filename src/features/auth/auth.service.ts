// 登録・ログインまわりのユースケース。
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { ValidationError } from '@/lib/errors'
import {
  RESET_TOKEN_MS,
  VERIFY_TOKEN_MS,
  emailFromResetIdentifier,
  isVerifyIdentifier,
  parseEmail,
  parsePassword,
  parseSignUp,
  resetIdentifier,
  sentRecently,
} from './auth.logic'
import { sendAuthMail } from './auth.mail'
import {
  createUser,
  deleteToken,
  findToken,
  findTokenExpiry,
  findUserForAuth,
  markEmailVerified,
  replaceToken,
  replaceUnverifiedUser,
  updatePassword,
} from './auth.repository'

const BCRYPT_ROUNDS = 10

const newToken = () => randomBytes(32).toString('hex')

async function sendVerification(email: string, now: Date): Promise<void> {
  const token = newToken()
  await replaceToken(email, token, new Date(now.getTime() + VERIFY_TOKEN_MS))
  await sendAuthMail('verify', email, token)
}

/** 新規登録。確認メールを送り、リンクを開くまではログインできない */
export async function signUp(raw: Parameters<typeof parseSignUp>[0], now: Date): Promise<void> {
  const input = parseSignUp(raw)
  const existing = await findUserForAuth(input.email)
  if (existing?.emailVerified) throw new ValidationError('このメールアドレスは、すでに登録されています。ログインするか、パスワードの再設定をお試しください。')
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS)
  // 確認メールを開かないまま登録し直した人は、今回の内容で上書きする
  if (existing) await replaceUnverifiedUser(existing.id, { name: input.name, passwordHash })
  else await createUser({ name: input.name, email: input.email, passwordHash })
  await sendVerification(input.email, now)
}

/**
 * 確認メールを送り直す。登録の有無は答えない（メールアドレスが登録済みかを探られないようにする）。
 * 短い間隔での連続送信は行わない。
 */
export async function resendVerification(rawEmail: unknown, now: Date): Promise<void> {
  const email = parseEmail(rawEmail)
  const user = await findUserForAuth(email)
  if (!user || user.emailVerified) return
  if (sentRecently(await findTokenExpiry(email), VERIFY_TOKEN_MS, now)) return
  await sendVerification(email, now)
}

/** メールのリンクから、メールアドレスの確認を済ませる。成功したら true */
export async function verifyEmail(token: unknown, now: Date): Promise<'verified' | 'invalid' | 'expired'> {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return 'invalid'
  const stored = await findToken(token)
  if (!stored || !isVerifyIdentifier(stored.identifier)) return 'invalid'
  if (stored.expires.getTime() < now.getTime()) {
    await deleteToken(token)
    return 'expired'
  }
  const verified = await markEmailVerified(stored.identifier, now)
  await deleteToken(token)
  return verified ? 'verified' : 'invalid'
}

/**
 * パスワード再設定のメールを送る。登録の有無は答えない。
 * Google でログインしている人（パスワードなし）にも送る（パスワードを設定すれば、どちらでもログインできるようになる）。
 */
export async function requestPasswordReset(rawEmail: unknown, now: Date): Promise<void> {
  const email = parseEmail(rawEmail)
  const user = await findUserForAuth(email)
  if (!user) return
  const identifier = resetIdentifier(email)
  if (sentRecently(await findTokenExpiry(identifier), RESET_TOKEN_MS, now)) return
  const token = newToken()
  await replaceToken(identifier, token, new Date(now.getTime() + RESET_TOKEN_MS))
  await sendAuthMail('reset', email, token)
}

/** 再設定のリンクが使えるかを確かめる（フォームを出す前の確認） */
export async function isResetTokenUsable(token: unknown, now: Date): Promise<boolean> {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false
  const stored = await findToken(token)
  return Boolean(stored && emailFromResetIdentifier(stored.identifier) && stored.expires.getTime() >= now.getTime())
}

/** 新しいパスワードを設定する */
export async function resetPassword(raw: { token: unknown; password: unknown; passwordConfirm: unknown }, now: Date): Promise<void> {
  const expired = new ValidationError('このリンクは無効か、期限が切れています。もう一度、再設定のメールを送ってください。')
  if (typeof raw.token !== 'string' || !/^[a-f0-9]{64}$/.test(raw.token)) throw expired
  const password = parsePassword(raw.password)
  if (raw.passwordConfirm !== password) throw new ValidationError('パスワード（確認）が一致しません')
  const stored = await findToken(raw.token)
  const email = stored ? emailFromResetIdentifier(stored.identifier) : null
  if (!stored || !email) throw expired
  if (stored.expires.getTime() < now.getTime()) {
    await deleteToken(raw.token)
    throw expired
  }
  const updated = await updatePassword(email, await bcrypt.hash(password, BCRYPT_ROUNDS), now)
  // リンクは1回しか使えない
  await deleteToken(raw.token)
  if (!updated) throw expired
}

/**
 * ログインの前に、メールアドレスの確認が済んでいるかを調べる。
 * パスワードが合っているときだけ「未確認」と答える（登録の有無を探られないようにする）。
 */
export async function isUnverifiedLogin(rawEmail: unknown, rawPassword: unknown): Promise<boolean> {
  if (typeof rawEmail !== 'string' || typeof rawPassword !== 'string') return false
  const user = await findUserForAuth(rawEmail.trim())
  if (!user?.password || user.emailVerified) return false
  return bcrypt.compare(rawPassword, user.password)
}
