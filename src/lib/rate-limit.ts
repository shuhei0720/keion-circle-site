// 回数制限。「同じ相手からの試行」を数えて、決めた回数を超えたら止める。
import { createHash } from 'node:crypto'
import { log } from '@/lib/logging/logger'
import { prisma } from '@/lib/prisma'

const DAY_MS = 24 * 60 * 60 * 1000

/** 数える単位の名前を作る。メールアドレスや IP アドレスは、中身が分からない形（ハッシュ）にして保存する */
export function rateLimitKey(scope: string, ...parts: string[]): string {
  return `${scope}:${createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 40)}`
}

/**
 * どれか1つでも、期間内の回数が上限に達しているか。
 * 確かめられないとき（データベースの不調など）は「達していない」と答える（制限の不具合で、だれもログインできなくなるのを避ける）。
 */
export async function isRateLimited(limits: { key: string; limit: number }[], now: Date): Promise<boolean> {
  if (limits.length === 0) return false
  try {
    const rows = await prisma.rateLimit.findMany({ where: { key: { in: limits.map((l) => l.key) }, resetAt: { gt: now } }, select: { key: true, count: true } })
    return rows.some((row) => row.count >= (limits.find((l) => l.key === row.key)?.limit ?? Number.POSITIVE_INFINITY))
  } catch (err) {
    log.error('rateLimit.check', err)
    return false
  }
}

/** 1回ぶん数える。期間（windowMs）が過ぎていたら、1から数え直す */
export async function countRateLimit(keys: string[], windowMs: number, now: Date): Promise<void> {
  const resetAt = new Date(now.getTime() + windowMs)
  try {
    for (const key of keys) {
      const restarted = await prisma.rateLimit.updateMany({ where: { key, resetAt: { lte: now } }, data: { count: 1, resetAt } })
      if (restarted.count > 0) continue
      const counted = await prisma.rateLimit.updateMany({ where: { key }, data: { count: { increment: 1 } } })
      if (counted.count > 0) continue
      await prisma.rateLimit.createMany({ data: [{ key, count: 1, resetAt }], skipDuplicates: true })
      // 新しく数えはじめるついでに、とうに期限の切れた行を片付ける
      await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date(now.getTime() - DAY_MS) } } })
    }
  } catch (err) {
    log.error('rateLimit.count', err)
  }
}

export async function clearRateLimit(keys: string[]): Promise<void> {
  try {
    await prisma.rateLimit.deleteMany({ where: { key: { in: keys } } })
  } catch (err) {
    log.error('rateLimit.clear', err)
  }
}
