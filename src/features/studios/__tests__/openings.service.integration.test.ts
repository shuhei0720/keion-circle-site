// 予約サイトだけを代役にして、空きを読むところを確かめる。
import { rateLimitKey } from '@/lib/rate-limit'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { listOpenings } from '../openings.service'

// 本物と同じく、同じ名前なら覚えた答えを返し、失敗は覚えない
const mockKept = new Map<string, unknown>()
jest.mock('next/cache', () => ({
  unstable_cache: (run: () => Promise<unknown>, keys: string[]) => async () => {
    const key = keys.join('/')
    if (!mockKept.has(key)) mockKept.set(key, await run())
    return mockKept.get(key)
  },
}))

const NOW = new Date('2037-01-10T03:00:00.000Z')
const DAY = '2037-02-07'
const at = (hour: number) => hour * 60
const keys: string[] = [rateLimitKey('studio-openings-site')]
const newMember = async () => {
  const member = await createTestUser('member')
  keys.push(rateLimitKey('studio-openings', member.id))
  return member
}

const slot = (roomId: number, time: string) => ({ roomId, start: `${DAY} ${time}:00`, className: 'sche-pub' })
const SLOTS = ['13:00', '13:30', '14:00', '14:30'].flatMap((time) => [slot(1, time), slot(4037, time)]).concat([slot(4037, '15:00'), slot(4037, '15:30')])

/** 2つの予約サイトの代わり。Cookie と印が無ければ断る */
function openSites() {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const body = new URLSearchParams(init?.body as URLSearchParams | undefined)
    const headers = { 'set-cookie': 'session=abc; Path=/' }
    if (url.endsWith('/shop/673')) return new Response('\'_token\' : \'mark\' <li room-id="1" startTime="0"><li room-id="4037" startTime="0">', { headers })
    if (url.includes('/reserve/?')) return new Response('<html>', { headers })
    if (new Headers(init?.headers).get('cookie') !== 'session=abc') return new Response('', { status: 419 })
    if (url.endsWith('/get_schedule_shop')) return body.get('_token') === 'mark' && body.get('shop_id') === '673' ? Response.json(SLOTS) : new Response('', { status: 419 })
    return new Response(`<td data-date='${body.get('date')}' data-time='18:00' data-possible_times='1,2' state='posi'>`)
  })
}

beforeEach(() => {
  mockKept.clear()
  jest.replaceProperty(process, 'env', { ...process.env, STUDIO_DEV_ENDPOINT: undefined })
})
afterEach(() => jest.restoreAllMocks())
afterAll(async () => {
  await prisma.rateLimit.deleteMany({ where: { key: { in: keys } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('スタジオの空き', () => {
  it('2つの予約サイトから読む。バンドで使えない部屋は入れない', async () => {
    const sites = openSites()
    const member = await newMember()
    expect(await listOpenings(member, 'studiol-673', DAY, NOW)).toEqual([{ from: at(13), to: at(15) }, { from: at(14), to: at(15) }])
    expect(await listOpenings(member, '246-11', DAY, NOW)).toEqual([{ from: at(18), to: at(20) }])
    expect(sites.mock.calls.map(([url]) => String(url))).toEqual([
      'https://studi-ol.com/shop/673',
      'https://studi-ol.com/get_schedule_shop',
      `https://www.studio246.net/reserve/?si=11&ymd=${DAY}`,
      'https://www.studio246.net/reserve/ajax/ajax_timeline_sp_contents.php',
    ])
  })

  it('同じ店の同じ日は、だれが聞いても10分間は1回だけ読む', async () => {
    const sites = openSites()
    const [one, other] = [await newMember(), await newMember()]
    await listOpenings(one, 'studiol-673', DAY, NOW)
    await listOpenings(other, 'studiol-673', DAY, new Date(NOW.getTime() + 9 * 60_000))
    expect(sites).toHaveBeenCalledTimes(2)
    await listOpenings(other, 'studiol-673', DAY, new Date(NOW.getTime() + 10 * 60_000))
    expect(sites).toHaveBeenCalledTimes(4)
  })

  it('一覧に無い店・おかしい日・過ぎた日・1年より先は、読みに行かない。今日と1年先は読む', async () => {
    const sites = openSites()
    const member = await newMember()
    for (const [studio, day] of [['studiol-1', DAY], [null, DAY], ['246-11', '2037-02-30'], ['246-11', '2037-2-7'], ['246-11', null], ['246-11', '2037-01-09'], ['246-11', '2038-01-11']]) {
      expect(await listOpenings(member, studio, day, NOW)).toBeNull()
    }
    expect(sites).not.toHaveBeenCalled()
    for (const day of ['2037-01-10', '2038-01-10']) expect(await listOpenings(member, '246-11', day, NOW)).toHaveLength(1)
  })

  it('断られた・つながらない・作りが変わったときは、記録して null。次に聞かれたら読み直す', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const member = await newMember()
    const site = jest.spyOn(global, 'fetch')
    for (const answer of [async () => new Response('', { status: 503 }), async () => Promise.reject(new TypeError('fetch failed')), async () => new Response('<html>')]) {
      site.mockImplementation(answer)
      expect(await listOpenings(member, 'studiol-673', DAY, NOW)).toBeNull()
    }
    expect(warn).toHaveBeenCalledTimes(3)
    openSites()
    expect(await listOpenings(member, 'studiol-673', DAY, NOW)).toHaveLength(2)
  })

  it('1人1日300件まで', async () => {
    openSites()
    const member = await newMember()
    await listOpenings(member, '246-11', DAY, NOW)
    await prisma.rateLimit.update({ where: { key: rateLimitKey('studio-openings', member.id) }, data: { count: 299 } })
    expect(await listOpenings(member, '246-11', DAY, NOW)).not.toBeNull()
    expect(await listOpenings(member, '246-11', DAY, NOW)).toBeNull()
  })

  it('サイト全体では、1日3000件まで', async () => {
    openSites()
    await listOpenings(await newMember(), '246-11', DAY, NOW)
    await prisma.rateLimit.update({ where: { key: rateLimitKey('studio-openings-site') }, data: { count: 3000 } })
    expect(await listOpenings(await newMember(), '246-11', DAY, NOW)).toBeNull()
    await prisma.rateLimit.delete({ where: { key: rateLimitKey('studio-openings-site') } })
  })

  it('代役の接続先は、この端末だけ。外を指していたら使わない', async () => {
    const sites = openSites()
    const member = await newMember()
    process.env.STUDIO_DEV_ENDPOINT = 'https://evil.example/studios'
    await listOpenings(member, '246-11', DAY, NOW)
    expect(String(sites.mock.calls[0][0])).toMatch(/^https:\/\/www\.studio246\.net\//)
    process.env.STUDIO_DEV_ENDPOINT = 'http://localhost:3901/studios'
    await listOpenings(member, '246-09', DAY, NOW)
    expect(String(sites.mock.calls[2][0])).toMatch(/^http:\/\/localhost:3901\/studios\/246\//)
  })
})
