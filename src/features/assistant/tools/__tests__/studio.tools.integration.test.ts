import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { studioTools } from '../studio.tools'

// 空きを読むところは openings.service の結合テストで確かめる。ここでは、AI に渡す形だけを見る
const mockOpenings = jest.fn(async (..._: unknown[]): Promise<{ from: number; to: number }[] | null> => [{ from: 12 * 60, to: 15 * 60 }, { from: 13 * 60, to: 15 * 60 }])
jest.mock('@/features/studios/openings.service', () => ({ listOpenings: (...args: unknown[]) => mockOpenings(...args) }))

const now = new Date('2037-01-10T03:00:00.000Z')
async function check(input: Record<string, unknown>) {
  const actor = await createTestUser('member')
  const { run } = await studioTools[0].prepare({ actor, now, files: [], defer: () => {} }, input)
  return (await run()).result as { period: string; total: number; studios: Record<string, unknown>[]; not_shown?: string[] }
}

afterEach(() => mockOpenings.mockClear())
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('find_studio_openings', () => {
  it('駅名で探した店の、空き・電話・予約ページを返す', async () => {
    const found = await check({ period: '2037-02-07T13:00/17:00', query: '十三' })
    expect(found).toEqual({
      period: '2037年2月7日(土) 13:00〜17:00',
      total: 1,
      studios: [
        {
          name: 'スタジオ246 JUSO',
          status: '15:00まで',
          times: '前の時間× 13:00〜17:00× あとの時間×',
          notes: '13:00に始まる部屋は、15:00までしか使えません。 短い空き: 12:00〜15:00',
          near: '十三駅',
          tel: '06-6305-0246',
          booking_page: 'https://www.studio246.net/reserve/?si=11&ymd=2037-02-07',
        },
      ],
    })
  })

  it('省略すると、いつもの店。空きを読めない店も、電話と予約ページは返す', async () => {
    mockOpenings.mockResolvedValue(null)
    // サイトに1つの一覧なので、いまある行をよけておく
    const kept = await prisma.usualStudio.findMany()
    await prisma.usualStudio.deleteMany()
    await prisma.usualStudio.create({ data: { id: 'studiol-673' } })
    try {
      const { total, studios } = await check({ period: '2037-02-07T13:00' })
      expect(total).toBe(1)
      expect(studios).toEqual([{ name: 'ベースオントップ アメ村店', openings_unknown: true, near: '四ツ橋駅から徒歩2分', tel: '06-6214-5341', booking_page: 'https://studi-ol.com/shop/673' }])
    } finally {
      await prisma.usualStudio.deleteMany()
      await prisma.usualStudio.createMany({ data: kept })
    }
  })

  it('受付前か満室の日は、× を並べない。スタジオ246 の朝7時より前は、読まずに分からないと返す', async () => {
    mockOpenings.mockResolvedValue([])
    const [closed] = (await check({ period: '2037-02-07T13:00/17:00', query: '十三' })).studios
    expect(closed).toMatchObject({ status: '受付前か満室' })
    expect(closed).not.toHaveProperty('times')
    mockOpenings.mockClear()
    const [early] = (await check({ period: '2037-02-07T05:00/08:00', query: '十三' })).studios
    expect(early).toMatchObject({ openings_unknown: true, tel: '06-6305-0246' })
    expect(mockOpenings).not.toHaveBeenCalled()
  })

  it('1回に6店まで読む。全部で何店あるかと、読まなかった店の名前は返す', async () => {
    const { total, studios, not_shown: notShown } = await check({ period: '2037-02-07T13:00/17:00', query: 'ベースオントップ' })
    expect(total).toBeGreaterThan(6)
    expect(studios).toHaveLength(6)
    expect(mockOpenings).toHaveBeenCalledTimes(6)
    expect(notShown).toHaveLength(total - 6)
    for (const name of notShown ?? []) expect(studios.map((studio) => studio.name)).not.toContain(name)

    // 読まなかった店は、名前で調べ直せる。全部を読めたときは、not_shown を付けない
    const again = await check({ period: '2037-02-07T13:00/17:00', query: notShown![0] })
    expect(again.studios.map((studio) => studio.name)).toContain(notShown![0])
    expect(await check({ period: '2037-02-07T13:00/17:00', query: '十三' })).not.toHaveProperty('not_shown')
  })

  it('時刻の無い日時・過ぎた日・終わりのおかしい日時は断る', async () => {
    await expect(check({ period: '2037-02-07' })).rejects.toThrow('時刻まで指定してください')
    await expect(check({ period: '2037-01-09T13:00/17:00' })).rejects.toThrow('過ぎた日の空きは調べられません')
    await expect(check({ period: '2037-02-07T13:00/99:00' })).rejects.toThrow('終わりの時刻が正しくありません')
    expect(mockOpenings).not.toHaveBeenCalled()
  })
})
