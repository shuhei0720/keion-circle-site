import { randomBytes } from 'node:crypto'
import { cleanUpTestData, createTestUser, prisma, trackUser } from '@/test-support/integration'
import { findUserIdByEmail } from '../user-email'

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

/** 決めたアドレスの人を作る。あとから作るほど、新しい人になる */
async function userWith(email: string, createdAt: Date): Promise<string> {
  const user = await prisma.user.create({ data: { email, name: '結合テスト', role: 'member', emailVerified: new Date(), emailNotifications: false, createdAt }, select: { id: true } })
  trackUser(user.id)
  return user.id
}

describe('findUserIdByEmail', () => {
  it('同じアドレスと、大文字・小文字だけが違うアドレスは、同じ人', async () => {
    const user = await createTestUser('member')
    expect(await findUserIdByEmail(user.email)).toBe(user.id)
    expect(await findUserIdByEmail(user.email.toUpperCase())).toBe(user.id)
    expect(await findUserIdByEmail(`x${user.email}`)).toBeNull()
  })

  it('1文字を _ に変えたアドレスや、% を入れたアドレスは、別の人（その人としてログインさせない）', async () => {
    const user = await createTestUser('member')
    const [local, domain] = user.email.split('@')
    const alike = [`${local.slice(0, -1)}_@${domain}`, `_${local.slice(1)}@${domain}`, `${local.toUpperCase().slice(0, -1)}_@${domain}`, `%@${domain}`, `${local.slice(0, 4)}%@${domain}`, `${local}@integration_test`, '%', '_'.repeat(user.email.length)]
    for (const typed of alike) expect([typed, await findUserIdByEmail(typed)]).toEqual([typed, null])
  })

  it('_ や % や \\ が入ったアドレスの人は、大文字・小文字が違っても見つかる。似たアドレスの古い人には当たらない', async () => {
    const tag = randomBytes(6).toString('hex')
    // 打ち消さないと、先に作った（古い）人のほうが当たる
    const plain = await userWith(`it-ta0ro0x-${tag}@integration.test`, new Date('2020-01-01'))
    const marked = await userWith(`it-ta_ro%x-${tag}@integration.test`, new Date('2020-01-02'))
    const slashed = await userWith(`it-ta\\ro-${tag}@integration.test`, new Date('2020-01-03'))
    expect(await findUserIdByEmail(`IT-TA_RO%X-${tag}@integration.test`)).toBe(marked)
    expect(await findUserIdByEmail(`IT-TA0RO0X-${tag}@integration.test`)).toBe(plain)
    expect(await findUserIdByEmail(`IT-TA\\RO-${tag}@integration.test`)).toBe(slashed)
  })

  it('大文字・小文字だけが違う人が2人いるときは、書いたとおりの人。どちらでもなければ、先に登録した人', async () => {
    const tag = randomBytes(6).toString('hex')
    // あとから登録した人を、先に入れる（入れた順で、たまたま通らないように）
    const newer = await userWith(`IT-TARO-${tag}@integration.test`, new Date('2020-01-02'))
    const older = await userWith(`It-Taro-${tag}@integration.test`, new Date('2020-01-01'))
    expect(await findUserIdByEmail(`it-taro-${tag}@integration.test`)).toBe(older)
    expect(await findUserIdByEmail(`IT-TARO-${tag}@integration.test`)).toBe(newer)
    expect(await findUserIdByEmail(`It-Taro-${tag}@integration.test`)).toBe(older)
  })

  it('_ が入ったアドレスの人は、1文字違いの古い人が10人いても見つかる', async () => {
    const tag = randomBytes(6).toString('hex')
    for (let digit = 0; digit < 10; digit++) await userWith(`it-a${digit}b-${tag}@integration.test`, new Date(Date.UTC(2020, 0, 1 + digit)))
    const marked = await userWith(`it-a_b-${tag}@integration.test`, new Date('2020-02-01'))
    expect(await findUserIdByEmail(`IT-A_B-${tag}@integration.test`)).toBe(marked)
  })

  it('長すぎるものと、制御文字が入ったものは、いない（データベースのエラーにしない）', async () => {
    const user = await createTestUser('member')
    for (const typed of [`${user.email}\0`, `\0${user.email}`, `${user.email}\n`, `${'a'.repeat(250)}@integration.test`]) expect(await findUserIdByEmail(typed)).toBeNull()
  })
})
