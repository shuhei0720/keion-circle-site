// メールアドレスから利用者を探す（ログインと登録の両方から使う）。
import { prisma } from '@/lib/prisma'

/**
 * メールアドレスに当たる利用者の ID を返す。いなければ null。
 * 大文字・小文字の違いは同じ人として扱う（`Taro@example.com` で登録した人が、Google から `taro@example.com` で
 * 戻ってきたときに、2人目を作らないため）。完全に一致する人がいれば、その人を優先する。
 */
export async function findUserIdByEmail(email: string): Promise<string | null> {
  const exact = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (exact) return exact.id
  const loose = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, orderBy: { createdAt: 'asc' }, select: { id: true } })
  return loose?.id ?? null
}
