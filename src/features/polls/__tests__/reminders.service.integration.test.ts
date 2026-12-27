import { sendPush } from '@/lib/push'
import { parseWallClock } from '@/lib/wallclock'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { answerPoll, cancelPoll } from '../polls.service'
import { sendPollReminders } from '../reminders.service'

// メールと通知の送信だけを代役にする（端末への送信は、members の push.service で確かめる）
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send } })) }))
jest.mock('@/lib/push', () => ({ sendPush: jest.fn() }))
const push = jest.mocked(sendPush)
process.env.RESEND_API_KEY = 're_integration_mocked'

type Mail = { to: string; subject: string; text: string }
/** 日本時間 2037年7月9日 18:30。締切は10日 */
const DAY_BEFORE = new Date('2037-07-09T09:30:00.000Z')
const ON_THE_DAY = new Date('2037-07-10T09:30:00.000Z')

// このテストが付けた印だけを片付ける（日付が 2037年7月 のもの）
const clearMarks = () => prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'poll-reminder', contains: ':2037-07-' } } })

let owner: Awaited<ReturnType<typeof createTestUser>>
beforeAll(async () => {
  owner = await createTestUser('member')
})
beforeEach(async () => {
  send.mockReset().mockResolvedValue({ data: [], error: null })
  push.mockReset().mockResolvedValue({ sent: new Set(), failed: new Set() })
  await clearMarks()
  await prisma.poll.deleteMany({ where: { userId: owner.id } })
})
afterAll(async () => {
  await clearMarks()
  await cleanUpTestData()
  await prisma.$disconnect()
})

const receiver = () => createTestUser('member', { emailNotifications: true })
/** 日程調整を作る。options は候補の日（7月の日にち） */
const create = async (title: string, options: number[], deadline: string | null = '2037-07-10T23:59', createdAt?: Date) => {
  const row = await prisma.poll.create({
    data: {
      title,
      kind: 'activity',
      userId: owner.id,
      createdAt,
      deadline: deadline ? parseWallClock(deadline) : null,
      options: { create: options.map((day) => ({ startsAt: new Date(Date.UTC(2037, 6, day, 19)) })) },
    },
    select: { id: true, options: { orderBy: { startsAt: 'asc' }, select: { id: true } } },
  })
  return { id: row.id, options: row.options.map((option) => option.id) }
}
/** 定時実行を1回動かして、渡した人に届いたメールを返す */
async function remind(now: Date, ...users: { email: string }[]): Promise<Mail[]> {
  send.mockClear()
  await sendPollReminders(now)
  return send.mock.calls.flatMap(([batch]) => batch as Mail[]).filter((mail) => users.some((user) => user.email === mail.to))
}

it('締切の前日に、答えていない候補が残っている人だけへ1通ずつ送る。次の日には送らない', async () => {
  const [waiting, partly, done] = [await receiver(), await receiver(), await receiver()]
  const muted = await createTestUser('member', { emailNotifications: false })
  const everyone = [waiting, partly, done, muted]
  // 8日は、もう過ぎた候補。答えていなくても、催促しない
  const poll = await create('催促の日程調整', [8, 20, 21])
  await answerPoll(partly, poll.id, { [poll.options[1]]: 'yes' }, '')
  await answerPoll(done, poll.id, { [poll.options[1]]: 'yes', [poll.options[2]]: 'no' }, '')

  const mails = await remind(DAY_BEFORE, ...everyone)
  expect(mails.map((mail) => mail.to).sort()).toEqual([waiting.email, partly.email].sort())
  expect(mails[0].subject).toBe('【BOLD軽音】日程調整の締切は7月10日(金)です「催促の日程調整」')
  expect(mails[0].text).toContain('未回答の候補があります。')
  expect(mails[0].text).toContain(`/polls/${poll.id}`)
  expect(await remind(ON_THE_DAY, ...everyone)).toEqual([])
})

it('ログインせずに自分の名前で答えた人には送らない。答えていない候補が残っていれば送る', async () => {
  const [done, partly] = [await receiver(), await receiver()]
  const poll = await create('リンクから答えた日程調整', [20, 21])
  const guest = (name: string | null, options: string[]) => prisma.pollGuest.create({ data: { pollId: poll.id, name: name!, answers: { create: options.map((optionId) => ({ optionId, value: 'no' })) } } })
  await guest(done.name, poll.options)
  await guest(partly.name, poll.options.slice(0, 1))
  expect((await remind(DAY_BEFORE, done, partly)).map((mail) => mail.to)).toEqual([partly.email])
})

it('締切なし・締切が先・中止した日程調整と、候補の日がすべて過ぎた日程調整では送らない', async () => {
  const member = await receiver()
  await create('締切なし', [20], null)
  await create('締切が先', [20], '2037-07-11T23:59')
  await create('締切が過ぎた', [20], '2037-07-08T23:59')
  await create('候補が過ぎた', [7, 8])
  await cancelPoll(owner, (await create('中止', [20])).id)
  expect(await remind(DAY_BEFORE, member)).toEqual([])
})

it('前日に1通も送れなかったら、締切の日に送る', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const member = await receiver()
  await create('送れない日程調整', [20])
  send.mockResolvedValue({ data: null, error: { message: 'down' } })
  await expect(sendPollReminders(DAY_BEFORE)).rejects.toThrow('送れませんでした')
  send.mockResolvedValue({ data: [], error: null })
  expect(await remind(ON_THE_DAY, member)).toHaveLength(1)
})

it('メールが全部失敗して通知だけが届いた日は、届かなかった人にだけ、次の日に送り直す', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const [withPhone, mailOnly] = [await receiver(), await receiver()]
  await create('通知だけ届いた日程調整', [20])
  send.mockResolvedValue({ data: null, error: { message: 'daily limit' } })
  push.mockResolvedValue({ sent: new Set([withPhone.id]), failed: new Set() })
  await expect(sendPollReminders(DAY_BEFORE)).rejects.toThrow('人に送れませんでした')

  send.mockResolvedValue({ data: [], error: null })
  push.mockClear()
  expect((await remind(ON_THE_DAY, withPhone, mailOnly)).map((mail) => mail.to)).toEqual([mailOnly.email])
  expect([...push.mock.calls[0][0].keys()]).not.toContain(withPhone.id)
})

it('締切の前日に作ったら、締切の日に送る。締切の日に作ったら送らない', async () => {
  const member = await receiver()
  await create('前日に作った', [20], '2037-07-10T23:59', new Date('2037-07-09T01:00:00.000Z'))
  expect(await remind(DAY_BEFORE, member)).toEqual([])
  await create('締切の日に作った', [20], '2037-07-10T23:59', new Date('2037-07-10T01:00:00.000Z'))
  expect((await remind(ON_THE_DAY, member)).map((mail) => mail.subject)).toEqual([expect.stringContaining('「前日に作った」')])
})

it('たくさん作られても、1日に催促するのは5件まで。残りは、締切の日に送る', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  const member = await receiver()
  for (let i = 0; i < 7; i++) await create(`たくさん ${i}`, [20])
  expect(await remind(DAY_BEFORE, member)).toHaveLength(5)
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('"skipped":2'))
  expect(await remind(ON_THE_DAY, member)).toHaveLength(2)
})
