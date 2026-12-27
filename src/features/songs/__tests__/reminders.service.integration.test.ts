import { parseWallClock } from '@/lib/wallclock'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { sendSongPollReminders } from '../reminders.service'

// メールの送信だけを代役にする
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send } })) }))
process.env.RESEND_API_KEY = 're_integration_mocked'

type Mail = { to: string; subject: string; text: string }
/** 日本時間 2037年8月9日 18:30。締切は10日 */
const DAY_BEFORE = new Date('2037-08-09T09:30:00.000Z')
const ON_THE_DAY = new Date('2037-08-10T09:30:00.000Z')

// このテストが付けた印だけを片付ける（日付が 2037年8月 のもの）
const clearMarks = () => prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'song-poll-reminder', contains: ':2037-08-' } } })

let admin: Awaited<ReturnType<typeof createTestUser>>
beforeAll(async () => {
  admin = await createTestUser('admin')
})
beforeEach(async () => {
  send.mockReset().mockResolvedValue({ data: [], error: null })
  await clearMarks()
  await prisma.songPoll.deleteMany({ where: { userId: admin.id } })
})
afterAll(async () => {
  await clearMarks()
  await cleanUpTestData()
  await prisma.$disconnect()
})

const receiver = () => createTestUser('member', { emailNotifications: true })
const create = async (title: string, { songs = ['曲ア', '曲イ'], status = 'open', deadline = '2037-08-10T23:59', eventId }: { songs?: string[]; status?: string; deadline?: string | null; eventId?: string } = {}) =>
  prisma.songPoll.create({
    data: { title, status, eventId, userId: admin.id, deadline: deadline ? parseWallClock(deadline) : null, candidates: { create: songs.map((song) => ({ title: song })) } },
    select: { id: true, candidates: { select: { id: true } } },
  })
/** 定時実行を1回動かして、渡した人に届いたメールを返す */
async function remind(now: Date, ...users: { email: string }[]): Promise<Mail[]> {
  send.mockClear()
  await sendSongPollReminders(now)
  return send.mock.calls.flatMap(([batch]) => batch as Mail[]).filter((mail) => users.some((user) => user.email === mail.to))
}

it('締切の前日に、1票も入れていない人だけへ1通送る。次の日には送らない', async () => {
  const [waiting, voter] = [await receiver(), await receiver()]
  const muted = await createTestUser('member', { emailNotifications: false })
  const poll = await create('催促の曲の投票')
  await prisma.songVote.create({ data: { candidateId: poll.candidates[1].id, userId: voter.id, value: 'fair' } })

  const mails = await remind(DAY_BEFORE, waiting, voter, muted)
  expect(mails).toMatchObject([{ to: waiting.email, subject: '【BOLD軽音】曲の投票の締切は8月10日(月)です「催促の曲の投票」', text: expect.stringContaining(`/songs/${poll.id}`) }])
  expect(mails[0].text).toContain('未投票です。')
  expect(await remind(ON_THE_DAY, waiting, voter, muted)).toEqual([])
})

it('締切なし・締切が先・決定済み・候補なしの投票と、イベントが終わった投票では送らない', async () => {
  const member = await receiver()
  const { id: eventId } = await prisma.event.create({ data: { title: '終わったライブ', content: '', userId: admin.id, date: parseWallClock('2037-08-08T18:00')! }, select: { id: true } })
  await create('締切なし', { deadline: null })
  await create('締切が先', { deadline: '2037-08-11T23:59' })
  await create('決定済み', { status: 'decided' })
  await create('候補なし', { songs: [] })
  await create('終わったライブの曲', { eventId })
  expect(await remind(DAY_BEFORE, member)).toEqual([])
})
