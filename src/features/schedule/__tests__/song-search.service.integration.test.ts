// YouTube だけを代役にして、曲名から動画を探すところを確かめる。
import { rateLimitKey } from '@/lib/rate-limit'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { searchSongVideo } from '../song-search.service'

const NOW = new Date('2037-06-04T03:00:00.000Z')
const realKey = process.env.YOUTUBE_API_KEY
const actorIds: string[] = []
const newMember = async () => {
  const member = await createTestUser('member')
  actorIds.push(member.id)
  return member
}

// サイト全体の回数は、試しごとに0から数える
const SITE_KEY = rateLimitKey('song-search-site')
const forgetSite = () => prisma.rateLimit.deleteMany({ where: { key: SITE_KEY } })

beforeEach(forgetSite)
afterEach(() => {
  jest.restoreAllMocks()
  if (realKey === undefined) delete process.env.YOUTUBE_API_KEY
  else process.env.YOUTUBE_API_KEY = realKey
})
afterAll(async () => {
  await forgetSite()
  await prisma.rateLimit.deleteMany({ where: { key: { in: actorIds.map((id) => rateLimitKey('song-search', id)) } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('曲名から動画を探す', () => {
  it('鍵が無ければ、検索結果のページを返す。回数は数えない', async () => {
    delete process.env.YOUTUBE_API_KEY
    const member = await newMember()
    expect(await searchSongVideo(member, ' 曲 A ', NOW)).toEqual({ url: `https://www.youtube.com/results?search_query=${encodeURIComponent('曲 A')}`, isSearchUrl: true })
    expect(await prisma.rateLimit.count({ where: { key: rateLimitKey('song-search', member.id) } })).toBe(0)
  })

  it('メンバーも使える。1人1日30回まで。ほかの人の回数には響かない', async () => {
    process.env.YOUTUBE_API_KEY = 'test-key'
    const search = jest.spyOn(global, 'fetch').mockImplementation(async () => Response.json({ items: [{ id: { videoId: 'abcdefgh' } }] }))
    const [member, other] = [await newMember(), await newMember()]
    for (let i = 0; i < 30; i++) expect(await searchSongVideo(member, '曲', NOW)).toEqual({ url: 'https://www.youtube.com/watch?v=abcdefgh', isSearchUrl: false })
    await expect(searchSongVideo(member, '曲', NOW)).rejects.toThrow('上限に達しました')
    expect(search).toHaveBeenCalledTimes(30)
    expect(await searchSongVideo(other, '曲', NOW)).toMatchObject({ isSearchUrl: false })
    expect(await searchSongVideo(member, '曲', new Date(NOW.getTime() + 24 * 60 * 60 * 1000 + 1))).toMatchObject({ isSearchUrl: false })
  })

  it('サイト全体では1日60回まで。YouTube の側の枠が尽きたときも、URL を貼るように知らせる', async () => {
    process.env.YOUTUBE_API_KEY = 'test-key'
    const search = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response('{}', { status: 403 }))
    const member = await newMember()
    await expect(searchSongVideo(member, '曲', NOW)).rejects.toThrow('URL を貼ってください')
    // 鍵は URL に入れない（通信の記録に残るため）
    expect(String(search.mock.calls[0][0])).not.toContain('test-key')
    expect(search.mock.calls[0][1]).toMatchObject({ headers: { 'X-Goog-Api-Key': 'test-key' } })

    await prisma.rateLimit.update({ where: { key: SITE_KEY }, data: { count: 60 } })
    await expect(searchSongVideo(await newMember(), '曲', NOW)).rejects.toThrow('上限に達しました')
    expect(search).toHaveBeenCalledTimes(1)
  })
})
