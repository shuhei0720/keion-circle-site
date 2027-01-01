import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { changeAttendance } from '../proxy-attendance.repository'
import { answerAttendanceForMany } from '../proxy-attendance.service'
import { listAttendedSchedules, listAwaitingReports, listRecentPlaces } from '../schedule-choices.service'
import {
  addScheduleComment,
  answerAttendance,
  answerAttendanceFor,
  createScheduleAsAdmin,
  deleteScheduleAsAdmin,
  getSchedule,
  getScheduleIcs,
  listSchedules,
  notifyScheduleCancelled,
  notifyScheduleChanged,
  notifyScheduleCreated,
  removeScheduleComment,
  updateScheduleAsAdmin,
} from '../schedule.service'
import type { AttendanceStatus, ScheduleKind } from '../schedule.types'

// メールの送信だけを代役にして、送られる内容を確かめる（外部への通信はしない）
const send = jest.fn().mockResolvedValue({ data: [{ id: 'mail_1' }], error: null })
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ batch: { send } })),
}))
process.env.RESEND_API_KEY = 're_integration_mocked'

// 予定（6月5日 19:00）より前の時刻。現在時刻は「本来の時刻」で渡す
const BEFORE = new Date('2027-06-01T03:00:00Z')

const input = (over: Record<string, unknown> = {}) => ({
  kind: 'activity',
  title: '結合テストの予定',
  date: '2027-06-05T19:00',
  location: 'スタジオ難波',
  locationUrl: '',
  content: '',
  ...over,
})

/** 編集画面を開いたときの版 */
const versionOf = async (viewer: Actor, id: string, kind: ScheduleKind = 'activity') => (await getSchedule(viewer, kind, id)).version

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('出欠', () => {
  it('予定の日のうちは答えられ、日本時刻で日付が変わると断られる', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())

    // 始まったあと（日本時刻 6/5 23:59）でも、その日のうちは答えられる
    await answerAttendance(member, 'activity', id, 'yes', new Date('2027-06-05T14:59:00Z'))
    expect((await getSchedule(member, 'activity', id)).myStatus).toBe('yes')

    // 日本時刻 6/6 0:00
    await expect(answerAttendance(member, 'activity', id, 'no', new Date('2027-06-05T15:00:00Z'))).rejects.toThrow(ValidationError)
    await expect(answerAttendance(member, 'activity', id, 'clear', new Date('2027-06-05T15:00:00Z'))).rejects.toThrow(ValidationError)
    expect((await getSchedule(member, 'activity', id)).myStatus).toBe('yes')
  })

  it('答えるたびに上書きされ、人数に反映される。未回答にも戻せる', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())

    await answerAttendance(member, 'activity', id, 'yes', BEFORE)
    await answerAttendance(admin, 'activity', id, 'maybe', BEFORE)
    expect(await getSchedule(member, 'activity', id)).toMatchObject({ myStatus: 'yes', counts: { yes: 1, maybe: 1, no: 0 } })

    await answerAttendance(member, 'activity', id, 'no', BEFORE)
    expect(await getSchedule(member, 'activity', id)).toMatchObject({ myStatus: 'no', counts: { yes: 0, maybe: 1, no: 1 } })

    await answerAttendance(member, 'activity', id, 'clear', BEFORE)
    expect(await getSchedule(member, 'activity', id)).toMatchObject({ myStatus: null, counts: { yes: 0, maybe: 1, no: 0 } })
  })

  it('ライブにも同じように答えられる。一覧には自分の回答が出る', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id, kind } = await createScheduleAsAdmin(admin, input({ kind: 'event', title: '結合テストのライブ' }))
    expect(kind).toBe('event')
    await answerAttendance(member, 'event', id, 'yes', BEFORE)
    const mine = (await listSchedules(member)).find((s) => s.kind === 'event' && s.id === id)
    expect(mine).toMatchObject({ myStatus: 'yes', counts: { yes: 1, maybe: 0, no: 0 } })
    const others = (await listSchedules(admin)).find((s) => s.kind === 'event' && s.id === id)
    expect(others?.myStatus).toBeNull()
  })

  it('種類を選ぶと、その種類の予定だけが返る。選ばなければ、練習とライブの両方が返る', async () => {
    const admin = await createTestUser('admin')
    const activity = await createScheduleAsAdmin(admin, input())
    const event = await createScheduleAsAdmin(admin, input({ kind: 'event', title: '結合テストのライブ' }))
    const found = async (kind?: ScheduleKind) => (await listSchedules(admin, { kind })).filter(({ id }) => [activity.id, event.id].includes(id)).map((s) => s.kind)
    expect(await found('activity')).toEqual(['activity'])
    expect(await found('event')).toEqual(['event'])
    expect(await found()).toEqual(['activity', 'event'])
  })

  it('期間を渡すと、はじめの日の0時から、終わりの日の0時の手前までが返る（練習もライブも）', async () => {
    const admin = await createTestUser('admin')
    for (const kind of ['activity', 'event']) {
      const ids: Record<string, string> = {}
      for (const date of ['2037-02-28T23:59', '2037-03-01T00:00', '2037-03-31T23:59', '2037-04-01T00:00']) ids[(await createScheduleAsAdmin(admin, input({ kind, date }))).id] = date
      const march = await listSchedules(admin, { from: new Date('2037-03-01T00:00:00Z'), before: new Date('2037-04-01T00:00:00Z') })
      expect(march.flatMap(({ id }) => ids[id] ?? []).sort()).toEqual(['2037-03-01T00:00', '2037-03-31T23:59'])
    }
  })

  it('一覧には、はじめて答えた日時が入る。答えを変えても動かない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    const answeredAt = async () => (await listSchedules(member)).find((s) => s.id === id)!.myAnsweredAt
    expect(await answeredAt()).toBeNull()
    await answerAttendance(member, 'activity', id, 'yes', BEFORE)
    const first = await answeredAt()
    expect(Math.abs(first!.getTime() - Date.now())).toBeLessThan(60 * 1000)
    await answerAttendance(member, 'activity', id, 'no', BEFORE)
    expect(await answeredAt()).toEqual(first)
  })

  it('管理者は、ほかの人の出欠を代わりに入れられる。前の答えが返り、本人があとから変えられる', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    for (const kind of ['activity', 'event'] as const) {
      const { id } = await createScheduleAsAdmin(admin, input({ kind }))
      const answer = (status: string) => answerAttendanceFor(admin, { kind, id, userId: member.id, status }, BEFORE)
      expect(await answer('yes')).toMatchObject({ member: { name: member.name }, previous: null })
      expect(await getSchedule(member, kind, id)).toMatchObject({ myStatus: 'yes', counts: { yes: 1, maybe: 0, no: 0 } })
      expect((await getSchedule(admin, kind, id)).myStatus).toBeNull()
      expect((await answer('no')).previous).toBe('yes')
      await answerAttendance(member, kind, id, 'maybe', BEFORE)
      expect((await answer('clear')).previous).toBe('maybe')
      expect((await getSchedule(member, kind, id)).myStatus).toBeNull()
    }
  })

  it('代わりに入れられるのは管理者だけ。終わった予定・いない人・メール未確認の人・正しくない値は断る', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const other = await createTestUser('member')
    const unverified = await createTestUser('member', { verified: false })
    const { id } = await createScheduleAsAdmin(admin, input())
    const answer = (actor: Actor, userId: string, status: string, now = BEFORE, kind = 'activity') => answerAttendanceFor(actor, { kind, id, userId, status }, now)
    await expect(answer(other, member.id, 'yes')).rejects.toThrow(ForbiddenError)
    // 日本時刻 6/6 0:00
    await expect(answer(admin, member.id, 'yes', new Date('2027-06-05T15:00:00Z'))).rejects.toThrow(ValidationError)
    await expect(answer(admin, 'nobody', 'yes')).rejects.toThrow(NotFoundError)
    await expect(answer(admin, unverified.id, 'yes')).rejects.toThrow(NotFoundError)
    await expect(answer(admin, member.id, 'perhaps')).rejects.toThrow(ValidationError)
    await expect(answer(admin, member.id, '')).rejects.toThrow(ValidationError)
    await expect(answer(admin, member.id, 'yes', BEFORE, 'meeting')).rejects.toThrow(ValidationError)
    await expect(answer(admin, member.id, 'yes', BEFORE, 'event')).rejects.toThrow(NotFoundError)
    expect((await getSchedule(admin, 'activity', id)).attendees).toEqual([])
    // 当日いっぱいは入れられる。日本時刻 6/5 23:59
    await answer(admin, member.id, 'yes', new Date('2027-06-05T14:59:00Z'))
    expect((await getSchedule(admin, 'activity', id)).attendees).toHaveLength(1)
  })

  it('まとめて入れると、変えた人だけを保存する。開いたあとに答えが変わった人は上書きせず、名前を返す', async () => {
    const admin = await createTestUser('admin')
    const [first, second, third] = [await createTestUser('member'), await createTestUser('member'), await createTestUser('member')]
    const { id } = await createScheduleAsAdmin(admin, input())
    await answerAttendance(second, 'activity', id, 'maybe', BEFORE)
    await answerAttendance(third, 'activity', id, 'yes', BEFORE)
    const save = (changes: { userId: string; from: string; to: string }[], actor: Actor = admin, now = BEFORE) => answerAttendanceForMany(actor, { kind: 'activity', id, changes }, now)
    const statuses = async () => Object.fromEntries((await getSchedule(admin, 'activity', id)).attendees.map(({ user, status }) => [user.id, status]))

    // third は、画面では未回答だったあとに、本人が「参加」と答えた
    const result = await save([
      { userId: first.id, from: 'clear', to: 'no' },
      { userId: second.id, from: 'maybe', to: 'maybe' },
      { userId: third.id, from: 'clear', to: 'no' },
    ])
    expect([result.saved.map((user) => user.id), result.skipped.map((user) => user.id)]).toEqual([[first.id], [third.id]])
    expect(await statuses()).toEqual({ [first.id]: 'no', [second.id]: 'maybe', [third.id]: 'yes' })
    expect((await save([{ userId: first.id, from: 'no', to: 'clear' }])).saved).toHaveLength(1)
    expect(await statuses()).toEqual({ [second.id]: 'maybe', [third.id]: 'yes' })

    const change = { userId: second.id, from: 'maybe', to: 'yes' }
    await expect(save([change], first)).rejects.toThrow(ForbiddenError)
    await expect(save([change], admin, new Date('2027-06-05T15:00:00Z'))).rejects.toThrow(ValidationError)
    await expect(save([change, { userId: first.id, from: 'clear', to: 'perhaps' }])).rejects.toThrow(ValidationError)
    await expect(save([{ ...change, to: 'maybe' }])).rejects.toThrow(ValidationError)
    expect(await statuses()).toEqual({ [second.id]: 'maybe', [third.id]: 'yes' })
    // いなくなった人がいても、ほかの人の分は保存する
    expect(await save([{ ...change, userId: 'nobody' }, change])).toMatchObject({ saved: [{ id: second.id }], skipped: [], gone: 1 })
  })

  it.each<ScheduleKind>(['activity', 'event'])('もとの答えのままの人だけを変える（%s）。保存している途中に本人が答えても、消えない', async (kind) => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input({ kind }))
    const status = async () => (await getSchedule(member, kind, id)).myStatus
    const change = (from: AttendanceStatus | null, to: AttendanceStatus | null) => changeAttendance({ kind, scheduleId: id, userId: member.id }, { from, to })
    expect(await change(null, 'yes')).toBe(true)
    // 画面では未回答のまま → もう答えている
    expect(await change(null, 'no')).toBe(false)
    expect(await change('maybe', 'no')).toBe(false)
    expect(await change('maybe', null)).toBe(false)
    expect(await status()).toBe('yes')
    expect(await change('maybe', 'yes')).toBe(true)
    expect(await change('yes', 'no')).toBe(true)
    expect(await status()).toBe('no')
    expect(await change('no', null)).toBe(true)
    expect(await change('yes', null)).toBe(true)
    expect(await status()).toBeNull()
  })

  it('正しくない値・存在しない予定には答えられない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createScheduleAsAdmin(admin, input())
    await expect(answerAttendance(admin, 'activity', id, 'perhaps', BEFORE)).rejects.toThrow(ValidationError)
    await expect(answerAttendance(admin, 'meeting', id, 'yes', BEFORE)).rejects.toThrow(ValidationError)
    await expect(answerAttendance(admin, 'event', id, 'yes', BEFORE)).rejects.toThrow(NotFoundError)
  })
})

describe('予定から始める', () => {
  // ほかの試しの予定と重ならない月に置く
  const NOW = new Date('2041-03-15T03:00:00Z')

  it('報告がまだの予定と、参加する人がいる予定を選べる', async () => {
    const admin = await createTestUser('admin')
    const create = async (title: string, date: string, attended: boolean) => {
      const { id } = await createScheduleAsAdmin(admin, input({ title, date }))
      if (attended) await answerAttendance(admin, 'activity', id, 'yes', BEFORE)
      return id
    }
    const old = await create('古い練習', '2041-01-05T19:00', true)
    const february = await create('2月の練習', '2041-02-20T19:00', true)
    const march = await create('3月の練習', '2041-03-14T19:00', false)
    const coming = await create('これからの練習', '2041-03-20T19:00', true)
    const ids = [old, february, march, coming]
    const own = (items: { id: string }[]) => items.map((item) => item.id).filter((id) => ids.includes(id))
    expect(own(await listAwaitingReports(admin, NOW))).toEqual([march, february])
    expect(own(await listAttendedSchedules(admin, NOW))).toEqual([coming, february])
  })

  it('前に使った場所を、新しく登録した順に出す', async () => {
    const admin = await createTestUser('admin')
    const studio = await createScheduleAsAdmin(admin, input({ location: '結合テストのスタジオA', locationUrl: 'https://maps.app.goo.gl/a' }))
    const hall = await createScheduleAsAdmin(admin, input({ kind: 'event', location: '結合テストのホールB' }))
    // 続けて作ると、作った時刻が同じになることがある。ほかのテストの予定よりも新しくして、順番を決める
    await prisma.activitySchedule.update({ where: { id: studio.id }, data: { createdAt: new Date(Date.now() + 1000) } })
    await prisma.event.update({ where: { id: hall.id }, data: { createdAt: new Date(Date.now() + 2000) } })
    expect((await listRecentPlaces()).slice(0, 2)).toEqual([
      { name: '結合テストのホールB', url: '' },
      { name: '結合テストのスタジオA', url: 'https://maps.app.goo.gl/a' },
    ])
  })
})

describe('予定の管理', () => {
  it('メンバーは、予定の編集も削除もできない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    await expect(updateScheduleAsAdmin(member, id, input({ title: '書き換え' }), await versionOf(member, id), BEFORE)).rejects.toThrow(ForbiddenError)
    await expect(deleteScheduleAsAdmin(member, 'activity', id, new Date())).rejects.toThrow(ForbiddenError)
    expect((await getSchedule(member, 'activity', id)).title).toBe('結合テストの予定')
  })

  it('編集しても、出欠の回答は残る', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    await answerAttendance(member, 'activity', id, 'yes', BEFORE)
    await updateScheduleAsAdmin(admin, id, input({ title: '時間が変わりました', date: '2027-06-05T20:00' }), await versionOf(admin, id), BEFORE)
    const schedule = await getSchedule(member, 'activity', id)
    expect(schedule.title).toBe('時間が変わりました')
    expect(schedule.date?.toISOString()).toBe('2027-06-05T20:00:00.000Z')
    expect(schedule.myStatus).toBe('yes')
  })

  it.each(['activity', 'event'] as const)('編集画面を開いたあとに、ほかの人が直していたら、保存しない（%s）', async (kind) => {
    const first = await createTestUser('admin')
    const second = await createTestUser('admin')
    const { id } = await createScheduleAsAdmin(first, input({ kind }))
    const opened = await versionOf(second, id, kind)
    await updateScheduleAsAdmin(first, id, input({ kind, date: '2027-06-19T20:00' }), await versionOf(first, id, kind), BEFORE)
    await expect(updateScheduleAsAdmin(second, id, input({ kind, location: '場所だけ直す' }), opened, BEFORE)).rejects.toThrow('この予定が更新されました')
    expect((await getSchedule(first, kind, id)).date?.toISOString()).toBe('2027-06-19T20:00:00.000Z')
    // 読み込み直せば保存できる
    await updateScheduleAsAdmin(second, id, input({ kind, date: '2027-06-19T20:00', location: '場所だけ直す' }), await versionOf(second, id, kind), BEFORE)
    expect((await getSchedule(first, kind, id)).location).toBe('場所だけ直す')
  })

  it('削除すると、出欠とコメントも一緒に消える', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createScheduleAsAdmin(admin, input())
    await answerAttendance(member, 'activity', id, 'yes', BEFORE)
    await addScheduleComment(member, 'activity', id, '行きます')
    await deleteScheduleAsAdmin(admin, 'activity', id, new Date())
    await expect(getSchedule(admin, 'activity', id)).rejects.toThrow(NotFoundError)
    expect(await prisma.activityParticipant.count({ where: { activityScheduleId: id } })).toBe(0)
    expect(await prisma.comment.count({ where: { activityScheduleId: id } })).toBe(0)
  })

  it.each(['activity', 'event'] as const)('日時か場所を変えたときだけ、変える前と後を返す（%s）', async (kind) => {
    const admin = await createTestUser('admin')
    const { id } = await createScheduleAsAdmin(admin, input({ kind }))
    const update = async (over: Record<string, unknown>, now = BEFORE) => (await updateScheduleAsAdmin(admin, id, input({ kind, ...over }), await versionOf(admin, id, kind), now)).change

    expect(await update({ title: '題名だけ直す', content: '持ち物: 譜面台' })).toBeNull()
    expect(await update({ date: '2027-06-12T19:00', location: 'スタジオ梅田' })).toEqual({
      before: { title: '題名だけ直す', date: new Date('2027-06-05T19:00:00.000Z'), endsAt: null, location: 'スタジオ難波' },
      after: { title: '結合テストの予定', date: new Date('2027-06-12T19:00:00.000Z'), endsAt: null, location: 'スタジオ梅田' },
    })
    // 終わったあとの記録の直しは、知らせない
    expect(await update({ date: '2027-06-12T20:00' }, new Date('2027-07-01T03:00:00Z'))).toBeNull()
  })

  it.each(['activity', 'event'] as const)('終わりの時刻を入れて、直して、空にできる。終わりだけ変えたときも知らせる（%s）', async (kind) => {
    const admin = await createTestUser('admin')
    const { id } = await createScheduleAsAdmin(admin, input({ kind, endTime: '21:00' }))
    const endsAt = async () => (await getSchedule(admin, kind, id)).endsAt?.toISOString() ?? null
    expect(await endsAt()).toBe('2027-06-05T21:00:00.000Z')
    expect(await getScheduleIcs(admin, kind, id)).toContain('DTSTART:20270605T100000Z\r\nDTEND:20270605T120000Z')
    const update = async (over: Record<string, unknown>) => (await updateScheduleAsAdmin(admin, id, input({ kind, ...over }), await versionOf(admin, id, kind), BEFORE)).change

    // 早い時刻なら、翌日まで
    expect(await update({ endTime: '01:00' })).toMatchObject({ before: { endsAt: new Date('2027-06-05T21:00:00.000Z') }, after: { endsAt: new Date('2027-06-06T01:00:00.000Z') } })
    expect(await update({ endTime: '01:00' })).toBeNull()
    await expect(update({ endTime: '18:00' })).rejects.toThrow('終わりが、始まりより前の時刻になっています')
    expect(await endsAt()).toBe('2027-06-06T01:00:00.000Z')
    await update({ endTime: '' })
    expect(await endsAt()).toBeNull()
  })

  it.each(['activity', 'event'] as const)('懇親会のありなしを入れて、直して、未定に戻せる。懇親会だけの変更では知らせない（%s）', async (kind) => {
    const admin = await createTestUser('admin')
    const { id } = await createScheduleAsAdmin(admin, input({ kind }))
    const afterParty = async () => (await getSchedule(admin, kind, id)).afterParty
    expect(await afterParty()).toBeNull()
    for (const [value, expected] of [['yes', true], ['no', false], ['', null]] as const) {
      const { change } = await updateScheduleAsAdmin(admin, id, input({ kind, afterParty: value }), await versionOf(admin, id, kind), BEFORE)
      expect([change, await afterParty()]).toEqual([null, expected])
    }
  })

  it.each(['activity', 'event'] as const)('これからの予定を消したときだけ、知らせる内容を返す（%s）', async (kind) => {
    const admin = await createTestUser('admin')
    const coming = await createScheduleAsAdmin(admin, input({ kind }))
    const past = await createScheduleAsAdmin(admin, input({ kind }))
    expect(await deleteScheduleAsAdmin(admin, kind, coming.id, BEFORE)).toEqual({ title: '結合テストの予定', date: new Date('2027-06-05T19:00:00.000Z'), endsAt: null, location: 'スタジオ難波' })
    expect(await deleteScheduleAsAdmin(admin, kind, past.id, new Date('2027-07-01T03:00:00Z'))).toBeNull()
    await expect(deleteScheduleAsAdmin(admin, kind, past.id, BEFORE)).rejects.toThrow(NotFoundError)
  })

  it('変更と取り消しのメールは、受け取る設定の人にだけ届く。操作した本人には送らない', async () => {
    const admin = await createTestUser('admin', { emailNotifications: true })
    const member = await createTestUser('member', { emailNotifications: true })
    const off = await createTestUser('member', { emailNotifications: false })
    const before = { title: '定期練習', date: new Date('2027-06-05T19:00:00.000Z'), endsAt: null, location: 'スタジオ難波' }

    /** 送られたメールのうち、member に届いた1通 */
    const received = async (notify: () => Promise<void>) => {
      send.mockClear()
      await notify()
      const mails = send.mock.calls.flatMap(([batch]) => batch as { to: string; subject: string; text: string }[])
      const to = mails.map((mail) => mail.to)
      expect(to).not.toContain(admin.email)
      expect(to).not.toContain(off.email)
      return mails.filter((mail) => mail.to === member.email)
    }

    const created = (date: string, afterParty: boolean | null = null) => received(() => notifyScheduleCreated(admin.id, 'activity', 'cschedule', { ...before, date: new Date(date), afterParty }, BEFORE))
    // いまは、日本の時刻で 6月1日の 12:00
    const [today] = await created('2027-06-01T12:01:00.000Z')
    expect(today.text).toContain('出欠の回答をお願いします。')
    // 懇親会は、決めてあるときだけ、場所の下に書く
    expect(today.text).not.toContain('懇親会')
    expect((await created('2027-06-01T12:01:00.000Z', true))[0].text).toContain('場所: スタジオ難波\n懇親会: あり\n')
    expect((await created('2027-06-01T12:01:00.000Z', false))[0].text).toContain('場所: スタジオ難波\n懇親会: なし\n')
    // もう始まった予定と、あとから記録のために登録した予定では、送らない
    expect(await created('2027-06-01T12:00:00.000Z')).toEqual([])
    expect(await created('2027-06-01T00:00:00.000Z')).toEqual([])
    expect(await created('2027-05-31T23:59:00.000Z')).toEqual([])

    const changed = await received(() => notifyScheduleChanged(admin.id, 'activity', 'cschedule', { before, after: { ...before, location: 'スタジオ梅田' } }, BEFORE))
    expect(changed).toEqual([expect.objectContaining({ subject: '【BOLD軽音】予定の変更「定期練習」' })])
    expect(changed[0].text).toContain('練習の予定が変わりました。\n定期練習\n日時: 2027年6月5日(土) 19:00\n場所: スタジオ難波 → スタジオ梅田\n出欠が変わる人は、直してください。')
    expect(changed[0].text).toContain('/activity-schedules/cschedule')

    // 過ぎた日へ直したときは、できない回答を頼まない
    const [toPast] = await received(() => notifyScheduleChanged(admin.id, 'activity', 'cschedule', { before, after: { ...before, date: new Date('2026-06-05T19:00:00.000Z') } }, BEFORE))
    expect(toPast.text).toContain('2027年6月5日(土) 19:00 → 2026年6月5日(金) 19:00')
    expect(toPast.text).not.toContain('直してください')

    const cancelled = await received(() => notifyScheduleCancelled(admin.id, 'event', before))
    expect(cancelled).toEqual([expect.objectContaining({ subject: '【BOLD軽音】予定の取り消し「定期練習」' })])
    expect(cancelled[0].text).toContain('ライブの予定が取り消されました。\n定期練習\n日時: 2027年6月5日(土) 19:00\n場所: スタジオ難波')
    expect(cancelled[0].text).toMatch(/ライブの一覧を見る[\s\S]*\/events/)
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
