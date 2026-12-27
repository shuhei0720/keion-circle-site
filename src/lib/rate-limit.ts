// 回数と量の制限。「同じ相手からの試行」や「使った量」を数えて、決めた数を超えたら止める。
import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { log } from '@/lib/logging/logger'
import { prisma } from '@/lib/prisma'

const DAY_MS = 24 * 60 * 60 * 1000

/** 数える単位の名前を作る。メールアドレスなどは、そのまま残らない形（ハッシュ）にして保存する */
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

/** とうに期限の切れた行を片付ける。新しく数えはじめるついでに呼ぶ。片付けられなくても、数えるほうは続ける */
async function sweep(): Promise<void> {
  const old = new Date(Date.now() - DAY_MS).toISOString()
  try {
    // ほかの要求が使っている行は待たずに飛ばす（待ち合って止まらないように）
    await prisma.$executeRaw`DELETE FROM "RateLimit" WHERE "key" IN (SELECT "key" FROM "RateLimit" WHERE "resetAt" < ${old}::timestamp FOR UPDATE SKIP LOCKED)`
  } catch (err) {
    log.error('rateLimit.sweep', err)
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
      await sweep()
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
    // 1つの命令で「無ければ作り、あれば足す」（分けると、その間に行が片付けられたときに落ちる）
    const { count } = await prisma.rateLimit.upsert({ where: { key }, create: { key, count: 1, resetAt }, update: { count: { increment: 1 } }, select: { count: true } })
    if (count > limit) return false
  }
  return true
}

export type CountedRow = { key: string; count: number; resetAt: Date }

/**
 * 使った量を足して、足したあとの数を返す（回数ではなく、量で数えるとき）。
 * いくつもの単位を1つの命令で足す。期間が過ぎていたものは、amount から数え直す。
 * 数えられないとき（データベースの不調など）は例外を投げる。
 */
export async function addUsage(counters: { key: string; periodMs: number }[], amount: number, now: Date): Promise<CountedRow[]> {
  const at = (ms: number) => Prisma.sql`${new Date(ms).toISOString()}::timestamp`
  // 同時に来た要求どうしが待ち合って止まらないように、いつも同じ順で行を押さえる
  const rows = [...counters].sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ key, periodMs }) => Prisma.sql`(${key}, ${amount}::int, ${at(now.getTime() + periodMs)})`)
  const counted = await prisma.$queryRaw<CountedRow[]>`
    INSERT INTO "RateLimit" AS r ("key", "count", "resetAt") VALUES ${Prisma.join(rows)}
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN r."resetAt" <= ${at(now.getTime())} THEN EXCLUDED."count" ELSE r."count" + EXCLUDED."count" END,
      "resetAt" = CASE WHEN r."resetAt" <= ${at(now.getTime())} THEN EXCLUDED."resetAt" ELSE r."resetAt" END
    RETURNING r."key", r."count", r."resetAt"`
  if (counted.some(({ count }) => count === amount)) await sweep()
  return counted
}

/** 多めに足しておいた分を戻す。足したあとで期間が切れて、数え直しが始まっている行からは引かない */
export async function returnUsage(rows: CountedRow[], amount: number): Promise<void> {
  if (rows.length === 0) return
  const added = rows.map(({ key, resetAt }) => Prisma.sql`(${key}, ${resetAt.toISOString()}::timestamp)`)
  await prisma.$executeRaw`
    WITH held AS (SELECT "key" FROM "RateLimit" WHERE ("key", "resetAt") IN (${Prisma.join(added)}) ORDER BY "key" FOR UPDATE)
    UPDATE "RateLimit" AS r SET "count" = r."count" - ${amount}::int FROM held WHERE r."key" = held."key"`
}

export function readUsage(keys: string[], now: Date): Promise<CountedRow[]> {
  return prisma.rateLimit.findMany({ where: { key: { in: keys }, resetAt: { gt: now } } })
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
