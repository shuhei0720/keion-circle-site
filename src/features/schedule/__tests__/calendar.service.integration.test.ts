import { NotFoundError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { parseWallClock } from '@/lib/wallclock'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { getCalendarFeed, getCalendarUrl, renewCalendarUrl } from '../calendar.service'
import { addScheduleComment, answerAttendance, createScheduleAsAdmin, deleteScheduleAsAdmin } from '../schedule.service'

// 日本時間 2037年6月4日 12:00
const NOW = new Date('2037-06-04T03:00:00.000Z')

let admin: Actor
beforeAll(async () => {
  admin = await createTestUser('admin', { name: '名前は出ない管理者' })
})
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

const tokenOf = (url: string) => /\/api\/schedule\/calendar\/([\w-]{43})\.ics$/.exec(url)![1]
const feedOf = async (actor: Actor, now = NOW) => getCalendarFeed(tokenOf(await getCalendarUrl(actor)), now)
const create = async (title: string, date: string, kind: 'activity' | 'event' = 'activity') =>
  (await createScheduleAsAdmin(admin, { kind, title, date, location: 'スタジオ難波', locationUrl: '', content: '内容は出ない', songs: '[]' })).id

describe('URL', () => {
  it('同じ人には同じ URL、別の人には別の URL を返す。同時に開いても1つに決まる', async () => {
    const [one, other] = [await createTestUser('member'), await createTestUser('member')]
    const [first, second] = await Promise.all([getCalendarUrl(one), getCalendarUrl(one)])
    expect(first).toBe(second)
    expect(await getCalendarUrl(one)).toBe(first)
    expect(await getCalendarUrl(other)).not.toBe(first)
  })

  it('作り直すと、前の URL は使えない。ほかの人の URL は変わらない', async () => {
    const [one, other] = [await createTestUser('member'), await createTestUser('member')]
    const [before, others] = [await getCalendarUrl(one), await getCalendarUrl(other)]
    await renewCalendarUrl(one)
    const after = await getCalendarUrl(one)
    expect(after).not.toBe(before)
    await expect(getCalendarFeed(tokenOf(before), NOW)).rejects.toThrow(NotFoundError)
    expect(await getCalendarFeed(tokenOf(after), NOW)).toContain('BEGIN:VCALENDAR')
    expect(await getCalendarUrl(other)).toBe(others)
  })

  it('メンバーを消すと使えなくなる。形の違うものと、知らないものも断る', async () => {
    const member = await createTestUser('member')
    const token = tokenOf(await getCalendarUrl(member))
    await prisma.user.delete({ where: { id: member.id } })
    for (const bad of [token, '', 'x', 'A'.repeat(43), 'A'.repeat(5000), `${token}\0`]) await expect(getCalendarFeed(bad, NOW)).rejects.toThrow(NotFoundError)
  })
})

describe('中身', () => {
  it('登録・変更・取り消しが、すぐ反映される。日時未定の予定は入らない', async () => {
    const id = await create('カレンダーの練習', '2037-06-20T19:00')
    await create('カレンダーのライブ', '2037-06-21T17:00', 'event')
    // 画面からは作れないが、昔の予定には日時の無いものがある
    await prisma.activitySchedule.update({ where: { id: await create('カレンダーの日時未定', '2037-06-20T19:00') }, data: { date: null } })
    const feed = await feedOf(admin)
    expect(feed).toContain('SUMMARY:カレンダーの練習\r\nLOCATION:スタジオ難波\r\n')
    expect(feed).toContain('DTSTART:20370620T100000Z')
    expect(feed).toContain('SUMMARY:カレンダーのライブ\r\nLOCATION:スタジオ難波\r\n')
    expect(feed).toMatch(/\/events\/c[a-z0-9]+\r\n/)
    expect(feed).not.toContain('カレンダーの日時未定')

    await prisma.activitySchedule.update({ where: { id }, data: { date: parseWallClock('2037-06-20T20:00') } })
    expect(await feedOf(admin)).toContain('DTSTART:20370620T110000Z')
    await deleteScheduleAsAdmin(admin, 'activity', id, NOW)
    expect(await feedOf(admin)).not.toContain('カレンダーの練習')
  })

  it('終わりの時刻があれば、その長さで載る。無ければ2時間', async () => {
    const id = await create('カレンダーの長さ', '2037-06-25T13:00')
    const lines = async () => (await feedOf(admin)).split('BEGIN:VEVENT').find((event) => event.includes('SUMMARY:カレンダーの長さ'))
    expect(await lines()).toContain('DTEND:20370625T060000Z')
    await prisma.activitySchedule.update({ where: { id }, data: { endsAt: parseWallClock('2037-06-25T17:00') } })
    expect(await lines()).toContain('DTEND:20370625T080000Z')
  })

  it('1年前の日から載せる', async () => {
    await create('カレンダーの1年前', '2036-06-04T00:00')
    await create('カレンダーのもっと前', '2036-06-03T23:59')
    const feed = await feedOf(admin)
    expect(feed).toContain('カレンダーの1年前')
    expect(feed).not.toContain('カレンダーのもっと前')
    // 日付は日本時間で変わる（日本時間 6月4日 0:00 は、UTC ではまだ6月3日）
    const atMidnight = await feedOf(admin, new Date('2037-06-03T15:00:00.000Z'))
    expect(atMidnight).toContain('カレンダーの1年前')
    expect(atMidnight).not.toContain('カレンダーのもっと前')
  })

  it('ログインなしで読めるので、出欠・名前・内容・コメントは載せない', async () => {
    const id = await create('カレンダーの秘密', '2037-06-22T19:00')
    await answerAttendance(admin, 'activity', id, 'yes', NOW)
    await addScheduleComment(admin, 'activity', id, 'コメントは出ない')
    const feed = await feedOf(admin)
    const event = feed.split('BEGIN:VEVENT\r\n').find((part) => part.includes('カレンダーの秘密'))!
    expect(event.split('\r\n').map((line) => line.split(/[:;]/)[0])).toEqual(expect.arrayContaining(['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY', 'LOCATION', 'URL', 'END']))
    expect(event).not.toMatch(/DESCRIPTION|ATTENDEE|ORGANIZER|COMMENT/)
    for (const hidden of ['名前は出ない', '内容は出ない', 'コメントは出ない']) expect(feed).not.toContain(hidden)
  })
})
