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

/**
 * 1回ぶん使ってよいかを確かめて、同時に数える。どれか1つでも上限を超えたら false。
 * 先に数えてから判定するので、同時にたくさん送られても上限を超えない（費用やメールの歯止めに使う）。
 * 数えられないとき（データベースの不調など）は例外を投げる（歯止めの無いまま、進めないため）。
 */
export async function takeQuota(limits: { key: string; limit: number }[], windowMs: number, now: Date): Promise<boolean> {
  const resetAt = new Date(now.getTime() + windowMs)
  for (const { key, limit } of limits) {
    const restarted = await prisma.rateLimit.updateMany({ where: { key, resetAt: { lte: now } }, data: { count: 1, resetAt } })
    if (restarted.count > 0) continue
    const created = await prisma.rateLimit.createMany({ data: [{ key, count: 1, resetAt }], skipDuplicates: true })
    if (created.count > 0) continue
    const { count } = await prisma.rateLimit.update({ where: { key }, data: { count: { increment: 1 } }, select: { count: true } })
    if (count > limit) return false
  }
  return true
}

/**
 * 同じことを2回しないための「早い者勝ち」の印を付ける。
 * @returns 最初に呼んだときだけ true。2回目からは false
 * 印を付けられないとき（データベースの不調など）は例外を投げる（確かめられないまま、2回目を実行しないため）。
 */
export async function claimOnce(key: string, now: Date): Promise<boolean> {
  const { count } = await prisma.rateLimit.createMany({ data: [{ key, count: 1, resetAt: new Date(now.getTime() + 7 * DAY_MS) }], skipDuplicates: true })
  return count === 1
}

/** claimOnce の印が、すでに付いているものを返す */
export async function claimedKeys(keys: string[]): Promise<Set<string>> {
  const rows = await prisma.rateLimit.findMany({ where: { key: { in: keys } }, select: { key: true } })
  return new Set(rows.map((row) => row.key))
}
