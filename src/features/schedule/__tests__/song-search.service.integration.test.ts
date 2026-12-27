// YouTube だけを代役にして、曲名から動画を探すところを確かめる。
import { rateLimitKey } from '@/lib/rate-limit'
import { sealSecret } from '@/lib/secret-box'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { searchSongVideos } from '../song-search.service'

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

const forgetConnection = () => prisma.youTubeConnection.deleteMany()

beforeEach(forgetSite)
beforeEach(forgetConnection)
afterEach(() => {
  jest.restoreAllMocks()
  if (realKey === undefined) delete process.env.YOUTUBE_API_KEY
  else process.env.YOUTUBE_API_KEY = realKey
})
afterAll(async () => {
  await forgetSite()
  await forgetConnection()
  await prisma.rateLimit.deleteMany({ where: { key: { in: actorIds.map((id) => rateLimitKey('song-search', id)) } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

const FOUND = { items: [{ id: { videoId: 'abcdefgh' }, snippet: { title: '曲 &amp; 歌 &#39;26 &quot;公式&quot;', channelTitle: '架空バンド' } }, { id: { videoId: 'ijklmnop' }, snippet: { title: '曲', channelTitle: '別の人' } }, { id: {} }] }
const refused = (reason: string) => Response.json({ error: { errors: [{ reason }] } }, { status: 403 })

describe('曲名から動画を探す', () => {
  it('鍵が無く、チャンネルともつながっていなければ、検索結果のページを返す。回数は数えない', async () => {
    delete process.env.YOUTUBE_API_KEY
    const member = await newMember()
    expect(await searchSongVideos(member, ' 曲 A ', NOW)).toEqual({ searchPage: 'https://www.youtube.com/results?search_query=%E6%9B%B2+A' })
    // 200文字目が絵文字の途中でも、エラーにしない
    expect(await searchSongVideos(member, `${'あ'.repeat(199)}🎸`, NOW)).toHaveProperty('searchPage')
    expect(await prisma.rateLimit.count({ where: { key: rateLimitKey('song-search', member.id) } })).toBe(0)
  })

  it('鍵が無くても、チャンネルとつながっていれば、その鍵で探す。鍵が切れていれば、検索結果のページを返す', async () => {
    delete process.env.YOUTUBE_API_KEY
    const connection = { channelId: 'UCtest', channelTitle: '部のチャンネル', refreshToken: sealSecret('refresh-1', 'youtube-refresh-token'), connectedAt: NOW, expiredAt: null }
    await prisma.youTubeConnection.upsert({ where: { id: 'main' }, create: { id: 'main', ...connection }, update: connection })
    const remote = jest.spyOn(global, 'fetch').mockImplementation(async (url) => (String(url).endsWith('/token') ? Response.json({ access_token: 'access-1' }) : Response.json(FOUND)))
    expect(await searchSongVideos(await newMember(), '曲', NOW)).toMatchObject({ videos: [{ url: 'https://www.youtube.com/watch?v=abcdefgh' }, {}] })
    expect(remote.mock.calls.at(-1)?.[1]).toMatchObject({ headers: { Authorization: 'Bearer access-1' } })

    // 切れていると、探してはじめて分かったときも
    remote.mockImplementation(async () => Response.json({ error: 'invalid_grant' }, { status: 400 }))
    for (let i = 0; i < 2; i++) expect(await searchSongVideos(await newMember(), '曲', NOW)).toHaveProperty('searchPage')
    expect(await prisma.youTubeConnection.findUnique({ where: { id: 'main' } })).toMatchObject({ expiredAt: expect.any(Date) })
  })

  it('メンバーも使える。題名の記号は元に戻す。1人1日50回まで。ほかの人の回数には響かない', async () => {
    process.env.YOUTUBE_API_KEY = 'test-key'
    const search = jest.spyOn(global, 'fetch').mockImplementation(async () => Response.json(FOUND))
    const [member, other] = [await newMember(), await newMember()]
    for (let i = 0; i < 50; i++)
      expect(await searchSongVideos(member, '曲', NOW)).toEqual({
        videos: [
          { url: 'https://www.youtube.com/watch?v=abcdefgh', title: '曲 & 歌 \'26 "公式"', channel: '架空バンド' },
          { url: 'https://www.youtube.com/watch?v=ijklmnop', title: '曲', channel: '別の人' },
        ],
      })
    await expect(searchSongVideos(member, '曲', NOW)).rejects.toThrow('上限に達しました')
    expect(search).toHaveBeenCalledTimes(50)
    expect(await searchSongVideos(other, '曲', NOW)).toHaveProperty('videos')
    expect(await searchSongVideos(member, '曲', new Date(NOW.getTime() + 24 * 60 * 60 * 1000 + 1))).toHaveProperty('videos')
  })

  it('鍵の設定が違うときは、記録して、検索結果のページを返す', async () => {
    process.env.YOUTUBE_API_KEY = 'test-key'
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    jest.spyOn(global, 'fetch').mockImplementation(async () => refused('accessNotConfigured'))
    expect(await searchSongVideos(await newMember(), '曲', NOW)).toHaveProperty('searchPage')
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('サイト全体では1日90回まで。YouTube の側の枠が尽きたときも、URL を貼るように知らせる', async () => {
    process.env.YOUTUBE_API_KEY = 'test-key'
    const search = jest.spyOn(global, 'fetch').mockImplementation(async () => refused('quotaExceeded'))
    const member = await newMember()
    await expect(searchSongVideos(member, '曲', NOW)).rejects.toThrow('URL を貼ってください')
    // 鍵は URL に入れない（通信の記録に残るため）
    expect(String(search.mock.calls[0][0])).not.toContain('test-key')
    expect(search.mock.calls[0][1]).toMatchObject({ headers: { 'X-Goog-Api-Key': 'test-key' } })

    search.mockImplementation(async () => Response.json(FOUND))
    await prisma.rateLimit.update({ where: { key: SITE_KEY }, data: { count: 89 } })
    expect(await searchSongVideos(await newMember(), '曲', NOW)).toHaveProperty('videos')
    await expect(searchSongVideos(await newMember(), '曲', NOW)).rejects.toThrow('上限に達しました')
    expect(search).toHaveBeenCalledTimes(2)
  })
})
