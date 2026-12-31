import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import type { Actor } from '@/lib/session'
import { MAX_USUAL } from '../studios.logic'
import { listUsualStudios, setUsualStudio } from '../studios.service'
import { STUDIOS } from '../studio-list'

// サイトに1つの一覧なので、いまある行をよけておき、終わったら戻す
let kept: { id: string; createdAt: Date }[] = []
let member: Actor
const ids = async () => (await listUsualStudios()).map(({ id }) => id)
// 続けて足した店は、同じ千分の1秒に入ると、足した順でなく番号の順に並ぶ。並びを見ないときに使う
const sorted = (list: string[]) => [...list].sort()

beforeAll(async () => {
  kept = await prisma.usualStudio.findMany()
  member = await createTestUser('member')
})
beforeEach(() => prisma.usualStudio.deleteMany())
afterAll(async () => {
  await prisma.usualStudio.deleteMany()
  await prisma.usualStudio.createMany({ data: kept })
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('いつもの店', () => {
  it('メンバーなら足せて、足した順に並ぶ。外すと消える', async () => {
    await setUsualStudio(member, 'studiol-673', true)
    await prisma.usualStudio.update({ where: { id: 'studiol-673' }, data: { createdAt: new Date('2020-01-01') } })
    await setUsualStudio(member, '246-11', true)
    expect(await ids()).toEqual(['studiol-673', '246-11'])
    await setUsualStudio(member, '246-11', false)
    expect(await ids()).toEqual(['studiol-673'])
  })

  it('2回足しても1つ。無い店を外しても、エラーにしない', async () => {
    await setUsualStudio(member, '246-11', true)
    await setUsualStudio(member, '246-11', true)
    await setUsualStudio(member, 'studiol-673', false)
    expect(await ids()).toEqual(['246-11'])
  })

  it('探せる一覧に無い店は、足せず、外せない', async () => {
    for (const usual of [true, false]) await expect(setUsualStudio(member, 'studiol-1', usual)).rejects.toThrow('この店は探せる一覧にありません')
    expect(await ids()).toEqual([])
  })

  it('上限の6店まで足せて、7店目は断る。もう入っている店なら断らない', async () => {
    const some = STUDIOS.slice(0, MAX_USUAL + 1).map(({ id }) => id)
    for (const id of some.slice(0, MAX_USUAL)) await setUsualStudio(member, id, true)
    await expect(setUsualStudio(member, some[MAX_USUAL], true)).rejects.toThrow('上に出せるのは6店までです')
    await setUsualStudio(member, some[0], true)
    expect(sorted(await ids())).toEqual(sorted(some.slice(0, MAX_USUAL)))
  })

  it('2人が同時に足して7店になっても、先に足した6店だけを出す', async () => {
    const some = STUDIOS.slice(0, MAX_USUAL + 1).map(({ id }) => id)
    await prisma.usualStudio.createMany({ data: some.map((id, i) => ({ id, createdAt: new Date(Date.UTC(2027, 0, 1 + i)) })) })
    expect(await ids()).toEqual(some.slice(0, MAX_USUAL))
  })

  it('一覧から外れた店（閉店など）は、出さず、数にも入れない', async () => {
    const some = STUDIOS.slice(0, MAX_USUAL).map(({ id }) => id)
    await prisma.usualStudio.create({ data: { id: 'studiol-closed', createdAt: new Date('2027-01-01') } })
    for (const id of some) await setUsualStudio(member, id, true)
    expect(sorted(await ids())).toEqual(sorted(some))
  })
})
