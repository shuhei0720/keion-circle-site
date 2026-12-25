import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import {
  addScheduleComment,
  answerAttendance,
  createScheduleAsAdmin,
  deleteScheduleAsAdmin,
  getSchedule,
  getScheduleIcs,
  listSchedules,
  removeScheduleComment,
  updateScheduleAsAdmin,
} from '../schedule.service'

const input = (over: Record<string, unknown> = {}) => ({
  kind: 'activity',
  title: '結合テストの予定',
  date: '2027-06-05T19:00',
  location: 'スタジオ難波',
  locationUrl: '',
  content: '',
  ...over,
})

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('出欠', () => {
  it('答えるたびに上書きされ、人数に反映される。未回答にも戻せる', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())

    await answerAttendance(member, 'activity', id, 'yes')
    await answerAttendance(admin, 'activity', id, 'maybe')
    expect(await getSchedule(member, 'activity', id)).toMatchObject({ myStatus: 'yes', counts: { yes: 1, maybe: 1, no: 0 } })

    await answerAttendance(member, 'activity', id, 'no')
    expect(await getSchedule(member, 'activity', id)).toMatchObject({ myStatus: 'no', counts: { yes: 0, maybe: 1, no: 1 } })

    await answerAttendance(member, 'activity', id, 'clear')
    expect(await getSchedule(member, 'activity', id)).toMatchObject({ myStatus: null, counts: { yes: 0, maybe: 1, no: 0 } })
  })

  it('イベントにも同じように答えられる。一覧には自分の回答が出る', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id, kind } = await createScheduleAsAdmin(admin, input({ kind: 'event', title: '結合テストのライブ' }))
    expect(kind).toBe('event')
    await answerAttendance(member, 'event', id, 'yes')
    const mine = (await listSchedules(member)).find((s) => s.kind === 'event' && s.id === id)
    expect(mine).toMatchObject({ myStatus: 'yes', counts: { yes: 1, maybe: 0, no: 0 } })
    const others = (await listSchedules(admin)).find((s) => s.kind === 'event' && s.id === id)
    expect(others?.myStatus).toBeNull()
  })

  it('正しくない値・存在しない予定には答えられない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createScheduleAsAdmin(admin, input())
    await expect(answerAttendance(admin, 'activity', id, 'perhaps')).rejects.toThrow(ValidationError)
    await expect(answerAttendance(admin, 'meeting', id, 'yes')).rejects.toThrow(ValidationError)
    await expect(answerAttendance(admin, 'event', id, 'yes')).rejects.toThrow(NotFoundError)
  })
})

describe('予定の管理', () => {
  it('メンバーは、予定の編集も削除もできない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    await expect(updateScheduleAsAdmin(member, id, input({ title: '書き換え' }))).rejects.toThrow(ForbiddenError)
    await expect(deleteScheduleAsAdmin(member, 'activity', id)).rejects.toThrow(ForbiddenError)
    expect((await getSchedule(member, 'activity', id)).title).toBe('結合テストの予定')
  })

  it('編集しても、出欠の回答は残る', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    await answerAttendance(member, 'activity', id, 'yes')
    await updateScheduleAsAdmin(admin, id, input({ title: '時間が変わりました', date: '2027-06-05T20:00' }))
    const schedule = await getSchedule(member, 'activity', id)
    expect(schedule.title).toBe('時間が変わりました')
    expect(schedule.date?.toISOString()).toBe('2027-06-05T20:00:00.000Z')
    expect(schedule.myStatus).toBe('yes')
  })

  it('削除すると、出欠とコメントも一緒に消える', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    await answerAttendance(member, 'activity', id, 'yes')
    await addScheduleComment(member, 'activity', id, '行きます')
    await deleteScheduleAsAdmin(admin, 'activity', id)
    await expect(getSchedule(admin, 'activity', id)).rejects.toThrow(NotFoundError)
    expect(await prisma.activityParticipant.count({ where: { activityScheduleId: id } })).toBe(0)
    expect(await prisma.comment.count({ where: { activityScheduleId: id } })).toBe(0)
  })

  it('カレンダーに入れるデータは、日本時間の日時で出る', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createScheduleAsAdmin(admin, input())
    const ics = await getScheduleIcs(admin, 'activity', id)
    expect(ics).toContain('BEGIN:VEVENT')
    expect(ics).toContain('SUMMARY:結合テストの予定')
    // 19:00 JST = 10:00 UTC
    expect(ics).toContain('DTSTART:20270605T100000Z')
  })
})

describe('コメント', () => {
  it('書いた本人と管理者だけが消せる', async () => {
    const admin = await createTestUser('admin')
    const writer = await createTestUser('member')
    const other = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    await addScheduleComment(writer, 'activity', id, '少し遅れます')
    const [comment] = (await getSchedule(writer, 'activity', id)).comments
    await expect(removeScheduleComment(other, comment.id)).rejects.toThrow(ForbiddenError)
    await removeScheduleComment(admin, comment.id)
    expect((await getSchedule(writer, 'activity', id)).comments).toHaveLength(0)
  })
})
