import { LOGIN_FAILURES_PER_ACCOUNT, LOGIN_FAILURES_PER_ADDRESS, LOGIN_WINDOW_MS, clearLoginFailures, isLoginBlocked, recordLoginFailure } from '@/lib/login-guard'
import { prisma } from '@/lib/prisma'
import { clearRateLimit, countRateLimit, isRateLimited, rateLimitKey } from '@/lib/rate-limit'

const now = new Date('2027-01-10T03:00:00Z')
const later = (ms: number) => new Date(now.getTime() + ms)
const MINUTE = 60 * 1000

// テストごとに別の名前で数える（ほかのテストや開発中のデータと混ざらない）
const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const usedKeys: string[] = []
const key = (name: string) => {
  const k = rateLimitKey('it-rate', tag, name)
  usedKeys.push(k)
  return k
}
/** 例示用の IP アドレス（RFC 5737）。テストごとに変える */
let addressSerial = 0
const newAddress = () => `203.0.113.${(addressSerial++ % 250) + 1}`
const email = (name: string) => `it-${tag}-${name}@integration.test`

/** ログインの失敗を数える（あとで、このテストが作った行だけを消せるように、名前を控えておく） */
async function fail(target: string, address: string, at: Date = now): Promise<void> {
  usedKeys.push(rateLimitKey('login', target.trim().toLowerCase(), address), rateLimitKey('login-from', address))
  await recordLoginFailure(target, address, at)
}

afterAll(async () => {
  // このテストが作った行だけを消す（開発中のデータには触らない）
  await clearRateLimit([...new Set(usedKeys)])
  await prisma.$disconnect()
})

describe('回数制限', () => {
  it('名前（key）には、元の値が残らない', () => {
    const k = rateLimitKey('login', 'someone@example.com', '203.0.113.7')
    expect(k).toMatch(/^login:[a-f0-9]{40}$/)
    expect(k).not.toContain('someone')
    expect(rateLimitKey('login', 'someone@example.com', '203.0.113.7')).toBe(k)
    expect(rateLimitKey('login', 'someone@example.com', '203.0.113.8')).not.toBe(k)
  })

  it('上限に達するまでは止めず、達したら止める', async () => {
    const k = key('limit')
    expect(await isRateLimited([{ key: k, limit: 3 }], now)).toBe(false)
    await countRateLimit([k], 10 * MINUTE, now)
    await countRateLimit([k], 10 * MINUTE, later(1000))
    expect(await isRateLimited([{ key: k, limit: 3 }], later(2000))).toBe(false)
    await countRateLimit([k], 10 * MINUTE, later(2000))
    expect(await isRateLimited([{ key: k, limit: 3 }], later(3000))).toBe(true)
  })

  it('期間が過ぎたら止めるのをやめ、1から数え直す', async () => {
    const k = key('window')
    for (let i = 0; i < 3; i++) await countRateLimit([k], 10 * MINUTE, now)
    expect(await isRateLimited([{ key: k, limit: 3 }], later(10 * MINUTE - 1000))).toBe(true)
    expect(await isRateLimited([{ key: k, limit: 3 }], later(10 * MINUTE))).toBe(false)

    await countRateLimit([k], 10 * MINUTE, later(11 * MINUTE))
    expect((await prisma.rateLimit.findUniqueOrThrow({ where: { key: k } })).count).toBe(1)
    expect(await isRateLimited([{ key: k, limit: 3 }], later(11 * MINUTE))).toBe(false)
  })

  it('消すと、数え直しになる', async () => {
    const k = key('clear')
    for (let i = 0; i < 3; i++) await countRateLimit([k], 10 * MINUTE, now)
    await clearRateLimit([k])
    expect(await isRateLimited([{ key: k, limit: 3 }], now)).toBe(false)
  })
})

describe('ログインの連続失敗', () => {
  it('同じ接続元から同じメールアドレスへ10回失敗すると、15分のあいだ止める', async () => {
    const address = newAddress()
    const target = email('victim')
    for (let i = 0; i < LOGIN_FAILURES_PER_ACCOUNT - 1; i++) await fail(target, address)
    expect(await isLoginBlocked(target, address, now)).toBe(false)
    await fail(target, address)
    expect(await isLoginBlocked(target, address, later(MINUTE))).toBe(true)
    // 大文字・小文字を変えても、同じ相手として数える
    expect(await isLoginBlocked(target.toUpperCase(), address, later(MINUTE))).toBe(true)
    expect(await isLoginBlocked(target, address, later(LOGIN_WINDOW_MS))).toBe(false)
  })

  it('ほかの接続元からのログインは止めない（本人を締め出すいたずらを防ぐ）', async () => {
    const attacker = newAddress()
    const target = email('locked')
    for (let i = 0; i < LOGIN_FAILURES_PER_ACCOUNT; i++) await fail(target, attacker)
    expect(await isLoginBlocked(target, attacker, now)).toBe(true)
    expect(await isLoginBlocked(target, newAddress(), now)).toBe(false)
  })

  it('ログインできたら、そのメールアドレスへの失敗の数はゼロに戻る', async () => {
    const address = newAddress()
    const target = email('recovered')
    for (let i = 0; i < LOGIN_FAILURES_PER_ACCOUNT - 1; i++) await fail(target, address)
    await clearLoginFailures(target, address)
    await fail(target, address)
    expect(await isLoginBlocked(target, address, now)).toBe(false)
  })

  it('メールアドレスを次々に変えても、同じ接続元からの失敗が50回に達したら止める', async () => {
    const address = newAddress()
    for (let i = 0; i < LOGIN_FAILURES_PER_ADDRESS; i++) await fail(email(`spray-${i}`), address)
    expect(await isLoginBlocked(email('never-tried'), address, now)).toBe(true)
    expect(await isLoginBlocked(email('never-tried'), newAddress(), now)).toBe(false)
  })

  it('接続元が分からないときは、メールアドレスごとの制限だけを掛ける（全員が巻き添えにならない）', async () => {
    const target = email('unknown-origin')
    for (let i = 0; i < LOGIN_FAILURES_PER_ACCOUNT; i++) await fail(target, 'unknown')
    expect(await isLoginBlocked(target, 'unknown', now)).toBe(true)
    expect(await isLoginBlocked(email('someone-else'), 'unknown', now)).toBe(false)
  })
})
