// 登録・ログインまわりの純粋関数。
import { ValidationError } from '@/lib/errors'
import { oneLine } from '@/lib/text'

export const PASSWORD_MIN = 8
/** bcrypt が扱えるのは 72 バイトまで（それ以上は切り捨てられる）。半角だけなので、文字数と同じ */
const PASSWORD_MAX = 72

/** 確認メールのリンクの有効時間 */
export const VERIFY_TOKEN_MS = 24 * 60 * 60 * 1000
/** パスワード再設定のリンクの有効時間 */
export const RESET_TOKEN_MS = 60 * 60 * 1000
/** 同じ宛先へメールを送り直せるまでの間隔 */
export const RESEND_INTERVAL_MS = 2 * 60 * 1000
/**
 * 同じ接続元から、登録・再設定のメールを頼める1日の回数。1か所からサイト全体の分を使い切れないように、その半分以下にする
 * （どちらも最初の1回から24時間で数え直すので、サイト全体の24時間のうちに、接続元の回数が一度戻ることがある）
 */
export const MAIL_REQUESTS_PER_ADDRESS = 15
/**
 * サイト全体で1日に送る、登録・再設定のメールの数。だれでも押せる画面なので、宛先を変えて押しつづけられると、
 * 送信サービスの1日の枠（無料では100通）を使い切り、お知らせも届かなくなる。片方を使い切られても、もう片方は送れるように分ける
 */
export const MAILS_PER_DAY: Record<LinkKind, number> = { verify: 40, reset: 30 }

export function parseEmail(raw: unknown): string {
  const email = typeof raw === 'string' ? raw.trim() : ''
  if (!email) throw new ValidationError('メールアドレスを入力してください')
  // 制御文字（NUL など）が入ったものは、あとで探せない（src/lib/user-email.ts が「いない」とする）ので、ここで断る。長さの上限も、あちらと同じにしておく
  if (email.length > 254 || /\p{Cc}/u.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('メールアドレスが正しくありません')
  return email
}

export function parsePassword(raw: unknown): string {
  const password = typeof raw === 'string' ? raw : ''
  if (password.length < PASSWORD_MIN) throw new ValidationError(`パスワードは${PASSWORD_MIN}文字以上で入力してください`)
  // 「表示」で打つと、日本語のキーボードでは全角が入る。次に半角で打つと合わず、ログインできなくなる
  if (!/^[\x20-\x7e]+$/.test(password)) throw new ValidationError('パスワードは半角の英数字と記号で入力してください')
  // 空白だけだと、何を打ったかを本人も確かめられない。ほかの文字と混ぜた空白は、そのまま使える
  if (!password.trim()) throw new ValidationError('空白だけのパスワードは使えません。英数字か記号を入れてください')
  if (password.length > PASSWORD_MAX) throw new ValidationError(`パスワードは${PASSWORD_MAX}文字以内で入力してください`)
  return password
}

/** 新規登録の入力。パスワードは、メールのリンクを開いたあとで決める */
export function parseSignUp(raw: { name: unknown; email: unknown }): { name: string; email: string } {
  const name = typeof raw.name === 'string' ? oneLine(raw.name) : ''
  if (!name) throw new ValidationError('名前を入力してください')
  if (name.length > 40) throw new ValidationError('名前は40文字以内で入力してください')
  return { name, email: parseEmail(raw.email) }
}

/** メールで送るリンクの種類。verify = 登録の完了、reset = パスワードの再設定 */
export type LinkKind = 'verify' | 'reset'

/**
 * トークンを保存するときの識別子。
 * メールアドレスではなく利用者の ID で作る（メールアドレスに「reset:」のような文字を入れて、
 * ほかの人・ほかの種類のトークンと同じ識別子にする細工ができないようにする）。
 */
export function linkIdentifier(kind: LinkKind, userId: string): string {
  return `${kind}:${userId}`
}

/** 識別子から、リンクの種類と利用者の ID を取り出す。この形でないもの（古い形式など）は null */
export function parseLinkIdentifier(identifier: string): { kind: LinkKind; userId: string } | null {
  const match = /^(verify|reset):([A-Za-z0-9_-]+)$/.exec(identifier)
  return match ? { kind: match[1] as LinkKind, userId: match[2] } : null
}

/**
 * 直前に送ったばかりかどうか。トークンの期限から、作った時刻を逆算して判定する。
 * @param expires いま保存されているトークンの期限
 * @param lifetimeMs そのトークンの有効時間
 */
export function sentRecently(expires: Date | null | undefined, lifetimeMs: number, now: Date): boolean {
  if (!expires) return false
  const elapsed = now.getTime() - (expires.getTime() - lifetimeMs)
  // 作った時刻が未来になる（＝有効時間の違うトークンが混ざった）ときは、送ったばかりとは見なさない
  return elapsed >= 0 && elapsed < RESEND_INTERVAL_MS
}

const SAME_SITE = 'http://same-site.invalid'

/** ログイン後の戻り先。サイト内のパスだけを通す（外部サイトへ飛ばされないようにする） */
export function safeReturnPath(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return '/'
  // タブ・改行などの制御文字はブラウザが取り除き、「\」は「/」と読み替えるので、「/<タブ>/evil.example」が外部サイトの URL に化ける
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return '/'
  let url: URL
  try {
    url = new URL(raw, SAME_SITE)
  } catch {
    return '/'
  }
  if (url.origin !== SAME_SITE) return '/'
  // 整えたあとのパスで確かめる（「/.//evil.example」は「//evil.example」になる）
  const path = `${url.pathname}${url.search}${url.hash}`
  if (path.startsWith('//')) return '/'
  // ログイン画面などへ戻すと、ログインできたのにログイン画面が出て分かりにくい
  if (path.startsWith('/auth/')) return '/'
  return path
}
