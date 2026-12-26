// 登録・ログインまわりのユースケース。
import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { isKnownAddress } from '@/lib/login-guard'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import {
  MAILS_PER_DAY,
  MAIL_REQUESTS_PER_ADDRESS,
  RESET_TOKEN_MS,
  VERIFY_TOKEN_MS,
  type LinkKind,
  linkIdentifier,
  parseEmail,
  parseLinkIdentifier,
  parsePassword,
  parseSignUp,
  sentRecently,
} from './auth.logic'
import { sendAuthMail } from './auth.mail'
import {
  createPendingUser,
  deleteToken,
  deleteTokensFor,
  findToken,
  findTokenExpiry,
  findUserForAuth,
  renamePendingUser,
  replaceToken,
  setPassword,
} from './auth.repository'

const BCRYPT_ROUNDS = 10
const DAY_MS = 24 * 60 * 60 * 1000
const LIFETIME_MS: Record<LinkKind, number> = { verify: VERIFY_TOKEN_MS, reset: RESET_TOKEN_MS }
const TOKEN_SHAPE = /^[a-f0-9]{64}$/
const TOO_MANY_MAILS = '送れるメールの上限に達しました。時間をおいてやり直してください（長くて24時間）。'
const UNUSABLE_LINK = 'リンクが無効か期限切れです。メールを送り直してください。'

const newToken = () => randomBytes(32).toString('hex')
/** リンクの値はパスワードと同じ働きをするので、データベースには SHA-256 だけを保存する（中を見られても使えない） */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/** リンクつきのメールを送る。送れなかったときはトークンを消す（すぐにやり直せるように） */
async function sendLink(kind: LinkKind, user: { id: string; email: string }, now: Date): Promise<void> {
  if (!(await takeQuota([{ key: `mail-site:${kind}`, limit: MAILS_PER_DAY[kind] }], DAY_MS, now))) {
    log.warn('auth.mailQuota', { kind })
    throw new ValidationError(TOO_MANY_MAILS)
  }
  const identifier = linkIdentifier(kind, user.id)
  const token = newToken()
  await replaceToken(identifier, hashToken(token), new Date(now.getTime() + LIFETIME_MS[kind]))
  try {
    await sendAuthMail(kind, user.email, token)
  } catch (err) {
    await deleteTokensFor(identifier)
    throw err
  }
}

/** この接続元がメールを頼める回数を1つ使う。登録の有無を探られないように、宛先を調べる前に数える */
async function takeMailRequest(address: string, now: Date): Promise<void> {
  if (!isKnownAddress(address)) return
  if (!(await takeQuota([{ key: rateLimitKey('mail-from', address), limit: MAIL_REQUESTS_PER_ADDRESS }], DAY_MS, now))) throw new ValidationError(TOO_MANY_MAILS)
}

/** 直前に同じ種類のメールを送ったばかりか（短い間隔での連続送信を防ぐ） */
async function justSent(kind: LinkKind, userId: string, now: Date): Promise<boolean> {
  return sentRecently(await findTokenExpiry(linkIdentifier(kind, userId)), LIFETIME_MS[kind], now)
}

/**
 * 新規登録。名前とメールアドレスだけを受け取り、確認メールを送る。
 * パスワードは、メールのリンクを開いた人が決める（メールアドレスの持ち主でない人が、
 * 先にパスワードを決めておくことができないようにする）。
 * @param address 接続元（`clientAddress`）
 */
export async function signUp(raw: Parameters<typeof parseSignUp>[0], address: string, now: Date): Promise<void> {
  const input = parseSignUp(raw)
  await takeMailRequest(address, now)
  const existing = await findUserForAuth(input.email)
  if (existing?.emailVerified) throw new ValidationError('このメールアドレスは登録済みです。ログインするか、パスワードを再設定してください。')
  let user: { id: string; email: string }
  if (existing) {
    // リンクを開かないまま登録し直した人は、今回の名前で上書きする
    await renamePendingUser(existing.id, input.name)
    user = existing
  } else {
    user = { id: await createPendingUser(input), email: input.email }
  }
  // 続けて「登録する」を押しても、メールは続けては送らない（さきほどのメールがそのまま使える）
  if (await justSent('verify', user.id, now)) return
  await sendLink('verify', user, now)
}

/** 確認メールを送り直す。登録の有無は答えない（メールアドレスが登録済みかを探られないようにする） */
export async function resendVerification(rawEmail: unknown, address: string, now: Date): Promise<void> {
  const email = parseEmail(rawEmail)
  await takeMailRequest(address, now)
  const user = await findUserForAuth(email)
  if (!user || user.emailVerified) return
  if (await justSent('verify', user.id, now)) return
  await sendLink('verify', user, now)
}

/**
 * パスワード再設定のメールを送る。登録の有無は答えない。
 * Google でログインしている人（パスワードなし）や、登録の途中の人にも送る（パスワードを決めれば、ログインできるようになる）。
 * @returns 送ったか。ログインしていない人の画面には出さない（登録の有無が分かってしまう）
 */
export async function requestPasswordReset(rawEmail: unknown, now: Date): Promise<boolean> {
  const user = await findUserForAuth(parseEmail(rawEmail))
  if (!user || (await justSent('reset', user.id, now))) return false
  await sendLink('reset', user, now)
  return true
}

/** ログインしていない人が、画面からパスワードの再設定を頼む。登録の有無は答えない */
export async function requestPasswordResetFromForm(rawEmail: unknown, address: string, now: Date): Promise<void> {
  const email = parseEmail(rawEmail)
  await takeMailRequest(address, now)
  await requestPasswordReset(email, now)
}

/** リンクのトークンを確かめ、だれのものかを返す。使えなければ null（期限切れのトークンは消す） */
async function resolveLink(kind: LinkKind, token: unknown, now: Date): Promise<{ userId: string; tokenHash: string } | null> {
  if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) return null
  const tokenHash = hashToken(token)
  const stored = await findToken(tokenHash)
  if (!stored) return null
  // 登録の完了用のリンクでパスワードを再設定する、といった使い回しはさせない
  const owner = parseLinkIdentifier(stored.identifier)
  if (!owner || owner.kind !== kind) return null
  if (stored.expires.getTime() < now.getTime()) {
    await deleteToken(tokenHash)
    return null
  }
  return { userId: owner.userId, tokenHash }
}

/** リンクが使えるかを確かめる（パスワードを決める欄を出す前の確認） */
export async function isLinkUsable(kind: LinkKind, token: unknown, now: Date): Promise<boolean> {
  return (await resolveLink(kind, token, now)) !== null
}

/**
 * メールのリンクから、パスワードを決める。
 * verify は登録の完了（メールアドレスも確認済みになる）、reset は再設定。
 * @returns 利用者のメールアドレス（続けてログインさせるため）
 */
export async function setPasswordWithLink(kind: LinkKind, raw: { token: unknown; password: unknown; passwordConfirm: unknown }, now: Date): Promise<{ email: string }> {
  // 入力の誤りでは、リンクを使い切らない（直してもう一度送れる）
  const password = parsePassword(raw.password)
  if (raw.passwordConfirm !== password) throw new ValidationError('パスワード（確認）が一致しません')
  const link = await resolveLink(kind, raw.token, now)
  if (!link) throw new ValidationError(UNUSABLE_LINK)
  const email = await setPassword(link.userId, await bcrypt.hash(password, BCRYPT_ROUNDS), now)
  // リンクは1回しか使えない
  await deleteToken(link.tokenHash)
  if (!email) throw new ValidationError(UNUSABLE_LINK)
  return { email }
}

/** 登録がまだ終わっていないメールアドレスか（ログインできなかった人に、理由を伝えるために使う） */
export async function isPendingSignUp(rawEmail: unknown): Promise<boolean> {
  if (typeof rawEmail !== 'string' || !rawEmail.trim()) return false
  const user = await findUserForAuth(rawEmail.trim())
  return Boolean(user && !user.emailVerified)
}
