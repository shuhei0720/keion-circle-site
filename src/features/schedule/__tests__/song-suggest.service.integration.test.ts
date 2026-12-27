// Apple の曲の検索だけを代役にして、曲名の候補を探すところを確かめる。
import { rateLimitKey } from '@/lib/rate-limit'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { suggestSongs } from '../song-suggest.service'

const NOW = new Date('2037-06-04T03:00:00.000Z')
const SONG = { trackName: '春の歌', artistName: '架空バンド', collectionName: 'アルバム', trackTimeMillis: 245_000 }
const keys: string[] = []
const newMember = async () => {
  const member = await createTestUser('member')
  keys.push(rateLimitKey('song-suggest', member.id))
  return member
}
const answer = (...responses: (() => Response)[]) => {
  let count = 0
  return jest.spyOn(global, 'fetch').mockImplementation(async () => responses[Math.min(count++, responses.length - 1)]())
}
const found = () => Response.json({ results: [SONG] })
const refused = () => new Response('', { status: 403 })

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}))
afterEach(() => jest.restoreAllMocks())
afterAll(async () => {
  await prisma.rateLimit.deleteMany({ where: { key: { in: keys } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('曲名の候補', () => {
  it('日本の曲を、打った言葉で探す。1文字と空白だけでは聞かない', async () => {
    const search = answer(found)
    const member = await newMember()
    for (const short of ['', ' は ', '　', null, 1]) expect(await suggestSongs(member, short, NOW)).toEqual([])
    expect(search).not.toHaveBeenCalled()
    expect(await suggestSongs(member, ' はる  の ', NOW)).toEqual([{ title: '春の歌', artist: '架空バンド', seconds: 245 }])
    const url = new URL(String(search.mock.calls[0][0]))
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ term: 'はる の', country: 'JP', entity: 'song' })
  })

  it('断られたら、2回まで聞き直す。それでもだめなら、空を返して記録する。要らなくなったら、聞き直さない', async () => {
    const member = await newMember()
    answer(refused, found)
    expect(await suggestSongs(member, 'はる', NOW)).toHaveLength(1)
    jest.restoreAllMocks()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const never = answer(refused)
    expect(await suggestSongs(member, 'はる', NOW)).toEqual([])
    expect(never).toHaveBeenCalledTimes(3)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(await suggestSongs(member, 'はる', NOW, AbortSignal.abort())).toEqual([])
    expect(never).toHaveBeenCalledTimes(3)
  })

  it('つながらない・答えの形がおかしいときも、空を返す', async () => {
    const member = await newMember()
    answer(() => {
      throw new DOMException('timeout', 'TimeoutError')
    })
    expect(await suggestSongs(member, 'はる', NOW)).toEqual([])
    jest.restoreAllMocks()
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    answer(() => new Response('<html>'))
    expect(await suggestSongs(member, 'はる', NOW)).toEqual([])
    answer(() => Response.json(null))
    expect(await suggestSongs(member, 'はる', NOW)).toEqual([])
  })

  it('代役の接続先は、この端末だけ。外を指していたら使わない', async () => {
    const search = answer(found)
    const member = await newMember()
    const kept = process.env.MUSIC_DEV_ENDPOINT
    for (const [dev, origin] of [['http://localhost:3901/music', 'http://localhost:3901'], ['https://localhost.example.com', 'https://itunes.apple.com']]) {
      process.env.MUSIC_DEV_ENDPOINT = dev
      await suggestSongs(member, 'はる', NOW)
      expect(new URL(String(search.mock.lastCall![0])).origin).toBe(origin)
    }
    if (kept === undefined) delete process.env.MUSIC_DEV_ENDPOINT
    else process.env.MUSIC_DEV_ENDPOINT = kept
  })

  it('1人1日500回を超えたら、聞かずに空を返す', async () => {
    const search = answer(found)
    const member = await newMember()
    await suggestSongs(member, 'はる', NOW)
    await prisma.rateLimit.update({ where: { key: rateLimitKey('song-suggest', member.id) }, data: { count: 499 } })
    expect(await suggestSongs(member, 'はる', NOW)).toHaveLength(1)
    expect(await suggestSongs(member, 'はる', NOW)).toEqual([])
    expect(search).toHaveBeenCalledTimes(2)
  })
})
