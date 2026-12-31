import { ForbiddenError, NotFoundError } from '@/lib/errors'
import { parseWallClock } from '@/lib/wallclock'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { createFeeSheetAsAdmin, deleteFeeSheetAsAdmin, getFeeSheet, listFeeSheets, listLastGuests, notifyFeeSheetCreated, settleFeeEntry, updateFeeSheetAsAdmin } from '../fees.service'
import { sendFeeReminders } from '../reminders.service'

// メールの送信だけを代役にする
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send } })) }))
process.env.RESEND_API_KEY = 're_integration_mocked'

type Mail = { to: string; subject: string; text: string }
type TestUser = Awaited<ReturnType<typeof createTestUser>>
const NOW = new Date('2037-08-01T03:00:00.000Z')
/** 日本時間 2037年8月9日 18:30。期限は10日 */
const DAY_BEFORE = new Date('2037-08-09T09:30:00.000Z')

// このテストが付けた印だけを片付ける（日付が 2037年8月 のもの）
const clearMarks = () => prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'fee-reminder', contains: ':2037-08-' } } })

let admin: TestUser
let member: TestUser
let other: TestUser
beforeAll(async () => {
  admin = await createTestUser('admin', { emailNotifications: true })
  member = await createTestUser('member', { emailNotifications: true })
  other = await createTestUser('member', { emailNotifications: true })
})
beforeEach(async () => {
  send.mockReset().mockResolvedValue({ data: [], error: null })
  await clearMarks()
  await prisma.feeSheet.deleteMany({ where: { userId: admin.id } })
})
afterAll(async () => {
  await clearMarks()
  await cleanUpTestData()
  await prisma.$disconnect()
})

type Raw = Parameters<typeof createFeeSheetAsAdmin>[1]
const raw = (over: Partial<Raw> = {}): Raw => ({
  title: '8月のスタジオ代',
  direction: 'collect',
  note: '',
  deadline: '2037-08-10',
  amountMode: 'each',
  amount: '1,000',
  members: [member, other].map(({ id }) => ({ userId: id, amount: '' })),
  guests: '',
  ...over,
})
const create = (over: Partial<Raw> = {}) => createFeeSheetAsAdmin(admin, raw(over))
const entryOf = async (sheetId: string, name: string) => (await getFeeSheet(member, sheetId)).entries.find((entry) => entry.name === name)!
/** 画面の「受け取った」「取り消す」を押す */
const settle = async (actor: TestUser, sheetId: string, name: string, settled = true, now = NOW) => {
  const { id: entryId, amount } = await entryOf(sheetId, name)
  return settleFeeEntry(actor, { sheetId, entryId, amount }, settled, now)
}
const mails = (...users: TestUser[]) => send.mock.calls.flatMap(([batch]) => batch as Mail[]).filter((mail) => users.some((user) => user.email === mail.to))

describe('表を作る・直す', () => {
  it('作った表が、入れた順に、金額と一緒に出る', async () => {
    const id = await create({ amountMode: 'split', amount: '10000', members: [{ userId: member.id, amount: '' }, { userId: other.id, amount: '2000' }], guests: '山田\n鈴木 1500' })
    const sheet = await getFeeSheet(other, id)
    // 10000 - 3500 を2人で割る
    expect(sheet.entries.map((entry) => [entry.userId, entry.name, entry.amount, entry.settledAt])).toEqual([
      [member.id, member.name, 3250, null],
      [other.id, other.name, 2000, null],
      [null, '山田', 3250, null],
      [null, '鈴木', 1500, null],
    ])
    expect((await listFeeSheets(member)).find((row) => row.id === id)).toMatchObject({ title: '8月のスタジオ代', direction: 'collect', entries: expect.arrayContaining([expect.objectContaining({ name: '山田' })]) })
  })

  it('前回の表の、登録していない人を返す。そのあとメンバーになった人は除く', async () => {
    await create({ guests: '古い人' })
    await create({ guests: '山田\n鈴木 1500\n入部した人' })
    await create()
    expect(await listLastGuests(admin)).toEqual(['山田', '鈴木', '入部した人'])
    const joined = await createTestUser('member')
    await prisma.user.update({ where: { id: joined.id }, data: { name: '入部した人' } })
    expect(await listLastGuests(admin)).toEqual(['山田', '鈴木'])
    await expect(listLastGuests(member)).rejects.toThrow(ForbiddenError)
  })

  it('メンバーは、作る・直す・消すことができない', async () => {
    const id = await create()
    const { version } = await getFeeSheet(member, id)
    await expect(createFeeSheetAsAdmin(member, raw())).rejects.toThrow(ForbiddenError)
    // 入力を読む前に断る
    await expect(createFeeSheetAsAdmin(member, raw({ guests: 'x'.repeat(200) }))).rejects.toThrow(ForbiddenError)
    await expect(updateFeeSheetAsAdmin(member, id, raw({ amount: '1' }), version)).rejects.toThrow(ForbiddenError)
    await expect(deleteFeeSheetAsAdmin(member, id)).rejects.toThrow(ForbiddenError)
    expect((await getFeeSheet(member, id)).entries).toHaveLength(2)
  })

  it('消すのは、その表だけ。ID が無いときや、もう無い表のときは、何も消さない', async () => {
    const [id, kept] = [await create(), await create()]
    await expect(deleteFeeSheetAsAdmin(admin, undefined as unknown as string)).rejects.toThrow()
    await deleteFeeSheetAsAdmin(admin, id)
    await expect(deleteFeeSheetAsAdmin(admin, id)).rejects.toThrow(NotFoundError)
    expect((await getFeeSheet(admin, kept)).entries).toHaveLength(2)
  })

  it('いないメンバーは入れられない。同じ人が2回届いても1行にする', async () => {
    await expect(create({ members: [{ userId: 'no-such-user', amount: '' }] })).rejects.toThrow('選んだメンバーが見つかりません')
    const id = await create({ members: [member, member].map((user) => ({ userId: user.id, amount: '' })) })
    expect((await getFeeSheet(admin, id)).entries).toHaveLength(1)
  })

  it('メンバーと同じ名前の、登録していない人は断る。すでに表にいる人は、あとから同じ名前のメンバーが増えても直せる', async () => {
    await expect(create({ guests: other.name! })).rejects.toThrow('はメンバーにいます')
    const guest = `あとから入る人${Date.now()}`
    const id = await create({ guests: guest })
    await prisma.user.update({ where: { id: (await createTestUser('member')).id }, data: { name: guest } })
    await updateFeeSheetAsAdmin(admin, id, raw({ title: '直した題名', guests: guest }), (await getFeeSheet(admin, id)).version)
    expect((await getFeeSheet(admin, id)).title).toBe('直した題名')
  })

  it('人と金額を直しても、済んだ人の行は動かない。合計を割るときは、済んだ人の分を引く。種類は変えられない', async () => {
    const id = await create({ guests: '山田、\n鈴木 1500' })
    await settle(admin, id, member.name!)
    await settle(admin, id, '山田')
    const update = async (over: Partial<Raw>) => updateFeeSheetAsAdmin(admin, id, raw(over), (await getFeeSheet(admin, id)).version)
    // 画面からは、済んでいない人だけが届く
    await update({ amountMode: 'split', amount: '5000', members: [{ userId: admin.id, amount: '' }], guests: '鈴木 1500' })
    const rows = async () => (await getFeeSheet(admin, id)).entries.map((entry) => [entry.name, entry.amount, entry.settledAt?.toISOString() ?? null, entry.settledBy?.id ?? null])
    const expected = [
      [member.name, 1000, NOW.toISOString(), admin.id],
      ['山田', 1000, NOW.toISOString(), admin.id],
      ['鈴木', 1500, null, null],
      [admin.name, 1500, null, null],
    ]
    expect(await rows()).toEqual(expected)
    // 作った値で、済んだ人の金額を変えようとしても、動かない
    await update({ amount: '1', members: [{ userId: member.id, amount: '900' }, { userId: admin.id, amount: '1500' }], guests: '鈴木 1500' })
    expect(await rows()).toEqual(expected)
    await expect(update({ direction: 'pay' })).rejects.toThrow('「集める」と「渡す」を変えられません')
  })

  it('開いている間に、ほかの人が表を直していたら、古い画面からの更新を断る', async () => {
    const id = await create()
    const first = await getFeeSheet(admin, id)
    await updateFeeSheetAsAdmin(admin, id, raw({ title: '直した題名' }), first.version)
    await expect(updateFeeSheetAsAdmin(admin, id, raw({ title: '古い画面' }), first.version)).rejects.toThrow('更新')
    expect((await getFeeSheet(admin, id)).title).toBe('直した題名')
  })

  it('開いている間に「受け取った」が付いただけなら、古い画面から直せる。付いた人の行は動かさない', async () => {
    const id = await create({ guests: '山田' })
    const opened = await getFeeSheet(admin, id)
    await settle(admin, id, member.name!)
    await settle(admin, id, '山田')
    // 古い画面からは、済んだ2人も、まだ済んでいない人として届く
    await updateFeeSheetAsAdmin(admin, id, raw({ title: '直した題名', amount: '1200', guests: '山田' }), opened.version)
    expect(await getFeeSheet(admin, id)).toMatchObject({
      title: '直した題名',
      entries: [
        { name: member.name, amount: 1000, settledAt: NOW },
        { name: other.name, amount: 1200, settledAt: null },
        { name: '山田', amount: 1000, settledAt: NOW },
      ],
    })
  })

  it('名前を直している間に、その人に「受け取った」が付いたら、古い画面からの更新を断る（同じ人が2行にならない）', async () => {
    const id = await create({ guests: '山田' })
    const opened = await getFeeSheet(admin, id)
    await settle(admin, id, '山田')
    await expect(updateFeeSheetAsAdmin(admin, id, raw({ guests: '山田太郎' }), opened.version)).rejects.toThrow('更新されました')
    // 登録していない人を消して、メンバーとして選び直していたときも同じ
    const withAdmin = [member, other, admin].map(({ id: userId }) => ({ userId, amount: '' }))
    await expect(updateFeeSheetAsAdmin(admin, id, raw({ members: withAdmin, guests: '' }), opened.version)).rejects.toThrow('更新されました')
    expect((await getFeeSheet(admin, id)).entries.map((entry) => entry.name)).toEqual([member.name, other.name, '山田'])
    // 外しただけなら通り、済んだ行は残る
    await updateFeeSheetAsAdmin(admin, id, raw({ title: '直した題名', guests: '' }), opened.version)
    expect(await getFeeSheet(admin, id)).toMatchObject({ title: '直した題名', entries: [{ name: member.name }, { name: other.name }, { name: '山田', settledAt: NOW }] })
  })

  it('開いている間に「受け取った」が取り消されていたら、古い画面からの更新を断る（その人が、古い画面の入力に無い）', async () => {
    const id = await create()
    await settle(admin, id, member.name!)
    const opened = await getFeeSheet(admin, id)
    await settle(admin, id, member.name!, false)
    await expect(updateFeeSheetAsAdmin(admin, id, raw({ title: '古い画面', members: [{ userId: other.id, amount: '' }] }), opened.version)).rejects.toThrow('更新')
    expect((await getFeeSheet(admin, id)).entries.map((entry) => entry.name)).toEqual([member.name, other.name])
  })

  it('メンバーを消しても、名前と金額と済んだ記録が残る', async () => {
    const leaver = await createTestUser('member')
    const id = await create({ members: [{ userId: leaver.id, amount: '' }] })
    await settle(admin, id, leaver.name!)
    await prisma.user.delete({ where: { id: leaver.id } })
    expect(await entryOf(id, leaver.name!)).toMatchObject({ userId: null, amount: 1000, settledAt: NOW })
  })
})

describe('「受け取った」', () => {
  it('集めるときは管理者だけ。払う本人は押せない', async () => {
    const id = await create()
    await expect(settle(member, id, member.name!)).rejects.toThrow(ForbiddenError)
    await settle(admin, id, member.name!)
    expect(await entryOf(id, member.name!)).toMatchObject({ settledAt: NOW, settledBy: { id: admin.id } })
    await expect(settle(member, id, member.name!, false)).rejects.toThrow(ForbiddenError)
  })

  it('渡すときは本人も押せて、自分で押したものは取り消せる。管理者が押したもの・ほかの人の分・登録していない人の分は動かせない', async () => {
    const id = await create({ direction: 'pay', guests: '山田' })
    await settle(member, id, member.name!)
    expect(await entryOf(id, member.name!)).toMatchObject({ settledAt: NOW, settledBy: { id: member.id } })
    await settle(member, id, member.name!, false)
    expect(await entryOf(id, member.name!)).toMatchObject({ settledAt: null, settledBy: null })
    await settle(admin, id, member.name!)
    await expect(settle(member, id, member.name!, false)).rejects.toThrow(ForbiddenError)
    for (const name of [other.name!, '山田']) await expect(settle(member, id, name)).rejects.toThrow(ForbiddenError)
  })

  it('開いている間に金額が直されていたら、付けない', async () => {
    const id = await create()
    const seen = await entryOf(id, member.name!)
    await updateFeeSheetAsAdmin(admin, id, raw({ amount: '1200' }), (await getFeeSheet(admin, id)).version)
    await expect(settleFeeEntry(admin, { sheetId: id, entryId: seen.id, amount: seen.amount }, true, NOW)).rejects.toThrow('金額が1,200円に変わっています')
    expect(await entryOf(id, member.name!)).toMatchObject({ amount: 1200, settledAt: null })
  })

  it('2回押しても、はじめに押した人と時刻を変えない。別の表の行と、外された人は断る', async () => {
    const id = await create()
    const target = { entryId: (await entryOf(id, member.name!)).id, amount: 1000 }
    await settle(admin, id, member.name!)
    await settle(await createTestUser('admin'), id, member.name!, true, new Date('2037-08-02T03:00:00.000Z'))
    expect(await entryOf(id, member.name!)).toMatchObject({ settledAt: NOW, settledBy: { id: admin.id } })
    for (const sheetId of [await create(), 'no-such-sheet']) await expect(settleFeeEntry(admin, { sheetId, ...target }, true, NOW)).rejects.toThrow(NotFoundError)
  })

  it('「外す」と「受け取った」が同時に来ても、済んだ人の記録は消えない', async () => {
    const id = await create()
    const { id: entryId } = await entryOf(id, other.name!)
    const { version } = await getFeeSheet(admin, id)
    const [updated, settled] = await Promise.allSettled([
      updateFeeSheetAsAdmin(admin, id, raw({ members: [{ userId: member.id, amount: '' }] }), version),
      settleFeeEntry(admin, { sheetId: id, entryId, amount: 1000 }, true, NOW),
    ])
    // 「外す」は、どちらが先でも通る（開いたあとに「受け取った」が付いただけなら、断らない）
    expect(updated.status).toBe('fulfilled')
    const row = (await getFeeSheet(admin, id)).entries.find((entry) => entry.id === entryId)
    // 「受け取った」が先なら、済んだ行は外さずに残す。「外す」が先なら、「受け取った」を断る
    if (settled.status === 'fulfilled') expect(row?.settledAt).toEqual(NOW)
    else expect(row).toBeUndefined()
  })
})

describe('お知らせメール', () => {
  it('作ったときに、表に入っている人へ、その人の金額を送る。入っていない人と、作った本人には送らない', async () => {
    const outsider = await createTestUser('member', { emailNotifications: true })
    const id = await create({ members: [{ userId: member.id, amount: '' }, { userId: other.id, amount: '500' }, { userId: admin.id, amount: '' }], note: '当日に現金で' })
    await notifyFeeSheetCreated(admin.id, id)
    const sent = mails(admin, member, other, outsider)
    expect(sent.map((mail) => mail.to).sort()).toEqual([member.email, other.email].sort())
    expect(sent.find((mail) => mail.to === member.email)).toMatchObject({ subject: '【BOLD軽音】集金「8月のスタジオ代」', text: expect.stringMatching(/金額: 1,000円[\s\S]*当日に現金で[\s\S]*\/fees\//) })
    expect(sent.find((mail) => mail.to === other.email)?.text).toContain('金額: 500円')
    // 金額が違っても、まとめて1回で送る
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('期限の前日に、払っていない人だけへ1通送る。渡すお金・済んだ人・期限が違う表では送らない', async () => {
    const id = await create()
    await create({ title: '渡すお金', direction: 'pay' })
    await create({ title: '期限が先', deadline: '2037-08-11' })
    await create({ title: '期限なし', deadline: '' })
    await settle(admin, id, other.name!)
    await sendFeeReminders(DAY_BEFORE)
    expect(mails(admin, member, other)).toMatchObject([{ to: member.email, subject: '【BOLD軽音】支払いの期限は8月10日(月)です「8月のスタジオ代」', text: expect.stringMatching(/未払いです。[\s\S]*金額: 1,000円/) }])
    // 前日のあとに金額を直しても、期限の日にもう1通は送らない
    await updateFeeSheetAsAdmin(admin, id, raw({ amount: '1200', members: [{ userId: member.id, amount: '' }] }), (await getFeeSheet(admin, id)).version)
    await sendFeeReminders(new Date('2037-08-10T09:30:00.000Z'))
    expect(mails(admin, member, other).filter((mail) => mail.subject.includes('「8月のスタジオ代」'))).toHaveLength(1)
  })

  it('全員が済んだ表は、1日に催促する数に入れない', async () => {
    const only = { members: [{ userId: member.id, amount: '' }] }
    for (let i = 0; i < 5; i++) await settle(admin, await create({ ...only, title: `済んだ表 ${i}` }), member.name!)
    await create({ ...only, title: '残っている表' })
    await sendFeeReminders(DAY_BEFORE)
    expect(mails(member).map((mail) => mail.subject)).toEqual([expect.stringContaining('「残っている表」')])
  })
})

it('期限は、その日の終わりとして保存する', async () => {
  expect((await getFeeSheet(admin, await create())).deadline).toEqual(parseWallClock('2037-08-10T23:59'))
})

it('過ぎた日の期限では作れない。直すときは、変えていない期限を残せる', async () => {
  await expect(createFeeSheetAsAdmin(admin, raw({ deadline: '2037-07-31' }), NOW)).rejects.toThrow('期限に、過ぎた日は選べません')
  // 今日が期限なら作れる
  const id = await createFeeSheetAsAdmin(admin, raw({ deadline: '2037-08-01' }), NOW)
  // 期限が過ぎたあと
  const later = new Date('2037-08-05T03:00:00.000Z')
  const update = async (over: Partial<Raw>) => updateFeeSheetAsAdmin(admin, id, raw(over), (await getFeeSheet(admin, id)).version, later)
  await update({ title: '題名だけ直す', deadline: '2037-08-01' })
  expect(await getFeeSheet(admin, id)).toMatchObject({ title: '題名だけ直す', deadline: parseWallClock('2037-08-01T23:59') })
  await expect(update({ deadline: '2037-08-04' })).rejects.toThrow('期限に、過ぎた日は選べません')
  await update({ deadline: '2037-08-20' })
  expect((await getFeeSheet(admin, id)).deadline).toEqual(parseWallClock('2037-08-20T23:59'))
})
