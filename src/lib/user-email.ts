// メールアドレスから利用者を探す（ログインと登録の両方から使う）。そのアドレスを信じてよいかも、ここで見分ける。
import { prisma } from '@/lib/prisma'

/** メールアドレスの長さの上限（登録のときの決まりと同じ） */
const MAX_EMAIL = 254
/** 大文字・小文字だけが違うアドレスは、数件まで（同じアドレスの書き方違いが、そう多くあることは無い） */
const MAX_LOOSE = 10

/**
 * SQL の LIKE で「何でも当たる文字」として働く % と _ を、ただの文字として探す形にする。
 * Prisma の「大文字・小文字を無視して等しい」は ILIKE になるので、打ち消さないと `tar_@example.com` が `taro@example.com` に当たる
 */
const asLiteral = (text: string) => text.replace(/[\\%_]/g, '\\$&')

/**
 * メールアドレスに当たる利用者の ID を返す。いなければ null。
 * 大文字・小文字の違いは同じ人として扱う（`Taro@example.com` で登録した人が、Google から `taro@example.com` で
 * 戻ってきたときに、2人目を作らないため）。完全に一致する人がいれば、その人を優先する。
 */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  // 長すぎるものと、改行などの制御文字が入ったものは、アドレスではない（NUL が入ると、データベースがエラーにする）。登録の入口（parseEmail）と同じ決まり
  if (email.length > MAX_EMAIL || /\p{Cc}/u.test(email)) return null
  const exact = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (exact) return exact.id
  const loose = await prisma.user.findMany({
    where: { email: { equals: asLiteral(email), mode: 'insensitive' } },
    orderBy: { createdAt: 'asc' },
    take: MAX_LOOSE,
    select: { id: true, email: true },
  })
  // データベースの見比べだけを頼りにしない。ここで別の人を返すと、その人としてログインできてしまう
  const wanted = email.toLowerCase()
  return loose.find((user) => user.email?.toLowerCase() === wanted)?.id ?? null
}

/**
 * Google が「このアドレスは確かめていない」と答えたか。
 * 確かめていないアドレスは、その持ち主のものとは限らないので、そのアドレスの利用者としてログインさせない。
 * 答えに印が無いときは、いままでどおり通す（Google の答えには、アドレスと一緒にこの印が入る。印が無いだけで止めると、もしものときに全員がログインできなくなる）
 */
export const isUnverifiedByGoogle = (profile: { email_verified?: unknown } | null | undefined): boolean =>
  profile?.email_verified === false || profile?.email_verified === 'false'
