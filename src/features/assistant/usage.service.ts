// AI の使用量の上限。ユーザー・端末・接続元のそれぞれで数え、どれか1つでも上限に達したら止める（ユーザーを作り直しても、上限は最初に戻らない）。
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { clientAddress } from '@/lib/login-guard'
import { addUsage, rateLimitKey, readUsage, returnUsage, type CountedRow } from '@/lib/rate-limit'
import { keyedHash } from '@/lib/secret-box'
import type { Usage } from './assistant.types'
import { ADDRESS_TIMES, FINISHING_TIMES, PERIODS, SITE_WEEK_LIMIT, addressBlock, costOf, costOfCut, inputEstimate, lastToReset, parseDevice, reachedMessage, reserveFor, toUsage, type Counted, type Counter, type ReplyTokens } from './usage.logic'

/** だれが、どこから使っているか。device は端末の印（まだ無ければ null）、address は接続元 */
export type Origin = { device: string | null; address: string }

export function originOf(headers: Headers, deviceCookie: string | undefined): Origin {
  return { device: parseDevice(deviceCookie), address: clientAddress(headers) }
}

/** 数える単位の名前。先頭の言葉は、ほかの回数制限と混ざらないようにするためのもの */
export function countersOf(userId: string, { device, address }: Origin): Counter[] {
  const block = addressBlock(address)
  const who = [
    { scope: 'user', id: userId, times: 1 },
    ...(device ? [{ scope: 'device', id: device, times: 1 }] : []),
    // IP アドレスは数が限られていて、ふつうのハッシュでは総当たりで戻せる。サイトの鍵を混ぜる
    ...(block ? [{ scope: 'address', id: keyedHash(block, 'address'), times: ADDRESS_TIMES }] : []),
  ]
  const periods = ['session', 'week'] as const
  return [
    ...who.flatMap(({ scope, id, times }) => periods.map((period) => ({ key: rateLimitKey(`assistant-${scope}-${period}`, id), period, limit: PERIODS[period].limit * times, site: false }))),
    { key: rateLimitKey('assistant-site-week'), period: 'week', limit: SITE_WEEK_LIMIT, site: true },
  ]
}

const join = (counters: Counter[], rows: CountedRow[]): Counted[] =>
  counters.flatMap((counter) => {
    const row = rows.find(({ key }) => key === counter.key)
    return row ? [{ ...counter, count: row.count, resetAt: row.resetAt }] : []
  })

const plus = (counted: Counted[], amount: number): Counted[] => counted.map((c) => ({ ...c, count: c.count + amount }))

/** 画面を開いたときの使用量 */
export async function getUsage(userId: string, origin: Origin, now: Date): Promise<Usage> {
  const counters = countersOf(userId, origin)
  return toUsage(join(counters, await readUsage(counters.map(({ key }) => key), now)), now)
}

type Who = { userId: string; origin: Origin; now: Date; signal: AbortSignal }

/** 頼み1回ぶんの使用量を数える係 */
export type Counting = Awaited<ReturnType<typeof startCounting>>

/**
 * 頼み1回ぶんを数えはじめる。
 * 数えられないとき（データベースの不調など）は例外を投げる（歯止めの無いまま、費用のかかる処理に進まないため）。
 */
export async function startCounting({ userId, origin, now, signal }: Who) {
  const counters = countersOf(userId, origin)
  let counted = join(counters, await readUsage(counters.map(({ key }) => key), now))
  /** 上限の何倍まで呼んでよいか */
  let times = 1

  function refuse(reached: Counted): never {
    // サイト全体が止まるのは、ふつうの使い方では起きない。管理者が気づけるように残す
    if (reached.site) log.warn('assistant.usage.siteReached', { userId })
    throw new ValidationError(reachedMessage(reached, now))
  }

  /** 仮の分を、実際の費用に直す。直せなくても頼みは続ける（使った量が、少しずれるだけのため） */
  async function settle(reserved: Counted[], amount: number, cost: number): Promise<void> {
    try {
      if (cost > amount) await addUsage(counters.map(({ key, period }) => ({ key, periodMs: PERIODS[period].ms })), cost - amount, now)
      if (cost < amount) await returnUsage(reserved, amount - cost)
      counted = plus(reserved, cost - amount)
    } catch (err) {
      log.error('assistant.usage.settle', err, { userId })
    }
  }

  return {
    /**
     * 受けてよいか。だめなら例外を投げる。道具を使う前に呼ぶ（確認の返事で、書き換えてから断ることにならないように）。
     * @param isNew 新しい頼みか。始めた頼みの続きと確認の返事は、上限を少し超えていても受ける
     */
    assertCanStart(isNew: boolean): void {
      times = isNew ? 1 : FINISHING_TIMES
      const reached = lastToReset(counted, times)
      if (reached) refuse(reached)
    },
    /**
     * AI を1回呼んで、かかった費用を数える。上限に達していたら、呼ばずに例外を投げる。
     * @param sentChars 送る会話の長さ
     * @param call AI の呼び出し。使った数が分かるたびに onTokens へ渡す（途中で止まっても、そこまでの分を数えるため）
     */
    async callModel<T extends { usage: ReplyTokens }>(sentChars: number, call: (onTokens: (tokens: ReplyTokens) => void) => Promise<T>): Promise<T> {
      const amount = reserveFor(sentChars)
      // 先に仮の分を足してから確かめるので、同時に送られても抜けられない
      const reserved = join(counters, await addUsage(counters.map(({ key, period }) => ({ key, periodMs: PERIODS[period].ms })), amount, now))
      const reached = lastToReset(plus(reserved, -amount), times)
      if (reached) {
        await settle(reserved, amount, 0)
        refuse(reached)
      }
      times = FINISHING_TIMES

      const startedAt = Date.now()
      let seen: ReplyTokens | null = null
      const reply = await call((tokens) => {
        seen = tokens
      }).catch(async (err: unknown) => {
        // 何も届かないうちに止められたときは、AI が読んだかどうか分からないので、読ませた分だけは数える
        const unseen = signal.aborted ? inputEstimate(sentChars) : 0
        await settle(reserved, amount, seen ? costOfCut(seen, Date.now() - startedAt) : unseen)
        throw err
      })
      await settle(reserved, amount, costOf(reply.usage))
      return reply
    },
    /** いまの使用量。画面を開いたときの量と新しさを比べるので、頼みを受けた時刻ではなく、いまの時刻を付ける */
    usage: (): Usage => ({ ...toUsage(counted, now), at: Date.now() }),
  }
}
