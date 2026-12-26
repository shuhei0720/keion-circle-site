import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { sendAttendanceReminders } from '../reminders.service'
import { answerAttendance, createScheduleAsAdmin } from '../schedule.service'

// メールの送信だけを代役にする
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send } })) }))
process.env.RESEND_API_KEY = 're_integration_mocked'

type Mail = { to: string; subject: string; text: string }
const HOUR = 60 * 60 * 1000
/** 日本時間 2037年6月4日 18:30。予定は6日 */
const TWO_DAYS_BEFORE = new Date('2037-06-04T09:30:00.000Z')
const DAY_BEFORE = new Date(TWO_DAYS_BEFORE.getTime() + 24 * HOUR)

// このテストが付けた印だけを片付ける（日付が 2037年6月 のもの）
const clearMarks = () => prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'attendance-reminder', contains: ':2037-06-' } } })

let admin: Actor & { email: string }
beforeAll(async () => {
  admin = await createTestUser('admin')
})
beforeEach(async () => {
  send.mockReset().mockResolvedValue({ data: [], error: null })
  await clearMarks()
  await prisma.activitySchedule.deleteMany({ where: { userId: admin.id } })
  await prisma.event.deleteMany({ where: { userId: admin.id } })
})
afterEach(() => jest.restoreAllMocks())
afterAll(async () => {
  await clearMarks()
  await cleanUpTestData()
  await prisma.$disconnect()
})

const receiver = () => createTestUser('member', { emailNotifications: true })
/** いままでに送ったメールのうち、渡した人あてのもの */
const mailsTo = (...users: { email: string }[]) => send.mock.calls.flatMap(([batch]) => batch as Mail[]).filter((mail) => users.some((user) => user.email === mail.to))
/** 定時実行を1回動かして、渡した人に届いたメールを返す */
async function remind(now: Date, ...users: { email: string }[]): Promise<Mail[]> {
  send.mockClear()
  await sendAttendanceReminders(now)
  return mailsTo(...users)
}

const create = async (kind: 'activity' | 'event', title: string, date = '2037-06-06T19:00') =>
  (await createScheduleAsAdmin(admin, { kind, title, date, location: 'スタジオ難波', locationUrl: '', content: '', songs: '[]' })).id

it('2日前に、未回答の人だけへ1通ずつ送る。活動とイベントの両方で、同じ日に何度呼ばれても、次の日も増えない', async () => {
  const [waiting, maybe, declined] = [await receiver(), await receiver(), await receiver()]
  const muted = await createTestUser('member', { emailNotifications: false })
  const unverified = await createTestUser('member', { emailNotifications: true, verified: false })
  const everyone = [waiting, maybe, declined, muted, unverified]
  const activity = await create('activity', '催促の練習')
  await create('event', '催促のライブ')
  await answerAttendance(maybe, 'activity', activity, 'maybe', TWO_DAYS_BEFORE)
  await answerAttendance(declined, 'activity', activity, 'no', TWO_DAYS_BEFORE)

  // 同じ回が2つ同時に呼ばれることがある
  await Promise.all([sendAttendanceReminders(TWO_DAYS_BEFORE), sendAttendanceReminders(TWO_DAYS_BEFORE)])
  const mails = mailsTo(...everyone)
  const to = (title: string) => mails.filter((mail) => mail.subject === `【BOLD軽音】出欠が未回答です「${title}」`).map((mail) => mail.to).sort()
  expect(to('催促の練習')).toEqual([waiting.email])
  expect(to('催促のライブ')).toEqual([waiting.email, maybe.email, declined.email].sort())
  const mail = mails.find((m) => m.subject.includes('催促の練習'))!
  expect(mail.text).toContain('日時: 2037年6月6日(土) 19:00\n場所: スタジオ難波')
  expect(mail.text).toContain(`/activity-schedules/${activity}`)

  expect(await remind(new Date(TWO_DAYS_BEFORE.getTime() + HOUR), ...everyone)).toEqual([])
  expect(await remind(DAY_BEFORE, ...everyone)).toEqual([])
})

it('日を変えた予定は、新しい日の2日前にもう一度送る', async () => {
  const member = await receiver()
  const id = await create('activity', '日を変える練習')
  expect(await remind(TWO_DAYS_BEFORE, member)).toHaveLength(1)
  await prisma.activitySchedule.update({ where: { id }, data: { date: new Date('2037-06-07T19:00:00.000Z') } })
  expect(await remind(DAY_BEFORE, member)).toMatchObject([{ text: expect.stringContaining('日時: 2037年6月7日(日) 19:00') }])
})

it('1通も送れなかったら、失敗として終わり、次の日にやり直す', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const member = await receiver()
  await create('activity', '送れない練習')
  send.mockResolvedValue({ data: null, error: { message: 'down' } })
  await expect(sendAttendanceReminders(TWO_DAYS_BEFORE)).rejects.toThrow('送れませんでした')
  send.mockResolvedValue({ data: [], error: null })
  expect(await remind(new Date(TWO_DAYS_BEFORE.getTime() + HOUR), member)).toEqual([])
  expect(await remind(DAY_BEFORE, member)).toHaveLength(1)
})

it('読み込みに失敗したら、同じ日にもう一度動かせば届く', async () => {
  const member = await receiver()
  await create('activity', '読めない練習')
  jest.spyOn(prisma.activitySchedule, 'findMany').mockRejectedValueOnce(new Error('接続できない'))
  await expect(sendAttendanceReminders(TWO_DAYS_BEFORE)).rejects.toThrow('接続できない')
  expect(await remind(new Date(TWO_DAYS_BEFORE.getTime() + HOUR), member)).toHaveLength(1)
})

it('時間帯の外と、確認用のサイトでは送らない。その日の1回目も使い切らない', async () => {
  const member = await receiver()
  await create('activity', '時間の外の練習')
  expect(await remind(new Date('2037-06-04T03:00:00.000Z'), member)).toEqual([])
  process.env.VERCEL_ENV = 'preview'
  try {
    expect(await remind(TWO_DAYS_BEFORE, member)).toEqual([])
  } finally {
    delete process.env.VERCEL_ENV
  }
  expect(await remind(TWO_DAYS_BEFORE, member)).toHaveLength(1)
})
