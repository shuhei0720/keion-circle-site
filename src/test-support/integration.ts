// 結合テスト用の道具。テストごとに専用のユーザーを作り、終わったら消す（共有の開発データを書き換えない）。
import { randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { rateLimitKey } from '@/lib/rate-limit'
import type { Role } from '@/lib/roles'
import type { Actor } from '@/lib/session'

const createdUserIds: string[] = []

/** テスト用のユーザーを作る。メールアドレスは毎回ちがうものにする */
export async function createTestUser(
  role: Role = 'member',
  options: { verified?: boolean; name?: string; passwordHash?: string | null; emailNotifications?: boolean } = {},
): Promise<Actor & { email: string }> {
  // 名前の終わりが数字だけだと、集金の欄で「名前 金額」と読まれる。英字から始める
  const tag = `u${randomBytes(6).toString('hex')}`
  const email = `it-${tag}@integration.test`
  const user = await prisma.user.create({
    data: {
      email,
      name: options.name ?? `結合テスト ${tag}`,
      role,
      emailVerified: options.verified === false ? null : new Date(),
      password: options.passwordHash ?? null,
      // お知らせメールの宛先になるのは、テストが明示したときだけ
      emailNotifications: options.emailNotifications ?? false,
    },
    select: { id: true, role: true, name: true },
  })
  createdUserIds.push(user.id)
  return { ...user, email }
}

/** あとで消す対象に加える（テスト対象の処理が作ったユーザー） */
export function trackUser(id: string): void {
  createdUserIds.push(id)
}

/**
 * テストで作ったユーザーと、その人が作ったデータを消す。afterAll で呼ぶ。
 * 予定・日程調整・曲の投票は「作った人が消えても残る」設定なので、先に消す。
 */
export async function cleanUpTestData(): Promise<void> {
  const ids = createdUserIds.splice(0)
  if (ids.length === 0) return
  await prisma.poll.deleteMany({ where: { userId: { in: ids } } })
  await prisma.songPoll.deleteMany({ where: { userId: { in: ids } } })
  await prisma.feeSheet.deleteMany({ where: { userId: { in: ids } } })
  await prisma.post.deleteMany({ where: { userId: { in: ids } } })
  await prisma.activitySchedule.deleteMany({ where: { userId: { in: ids } } })
  await prisma.event.deleteMany({ where: { userId: { in: ids } } })
  await prisma.verificationToken.deleteMany({ where: { identifier: { in: ids.flatMap((id) => [`verify:${id}`, `reset:${id}`]) } } })
  await prisma.rateLimit.deleteMany({ where: { key: { in: ids.flatMap((id) => [rateLimitKey('poll-create', id), rateLimitKey('push-try', id)]) } } })
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
}

export { prisma }
