import { ForbiddenError, ValidationError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { formatPeriod } from '@/lib/wallclock'
import { mapSearchUrl } from '@/features/schedule/schedule.logic'
import { deleteScheduleAsAdmin, getSchedule } from '@/features/schedule/schedule.service'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { getPollByKey } from '../guests.service'
import { periodValue } from '../polls.logic'
import {
  answerPoll,
  cancelPoll,
  createPollAsMember,
  decidePoll,
  deletePollAsManager,
  getPoll,
  listPolls,
  listRecentPeriods,
  notifyPollDecided,
  reopenPoll,
  updatePollAsManager as updatePollAt,
  withdrawAnswer,
} from '../polls.service'
import { markReopened, saveResponse } from '../polls.repository'

// メールの送信だけを代役にして、送られる内容を確かめる（外部への通信はしない）
const send = jest.fn().mockResolvedValue({ data: [{ id: 'mail_1' }], error: null })
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ batch: { send } })),
}))
process.env.RESEND_API_KEY = 're_integration_mocked'

/** 編集画面を開いたときの版 */
const versionOf = async (viewer: Actor, id: string) => (await getPoll(viewer, id)).version

/** 候補の日より前。作る・直すときも、この時点で確かめる（実際の時刻で確かめると、候補の日を過ぎたあとに落ちる） */
const NOW = new Date('2027-03-01T03:00:00Z')
const updatePollAsManager = (actor: Actor, id: string, raw: Parameters<typeof updatePollAt>[2], baseVersion: string) => updatePollAt(actor, id, raw, baseVersion, NOW)
/** 決める画面を開いたときの版と時刻 */
const openedBy = async (viewer: Actor, id: string) => ({ baseVersion: await versionOf(viewer, id), now: NOW })

const pollInput = (over: Record<string, unknown> = {}) => ({
  title: '結合テストの日程調整',
  description: '新曲を合わせます',
  kind: 'activity',
  location: 'スタジオ梅田',
  locationUrl: '',
  deadline: '',
  options: ['2027-03-06T19:00', '2027-03-13T19:00', '2027-03-14T13:00'],
  ...over,
})

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('日程調整の作成と回答', () => {
  it('メンバーが続けて作れるのは1日に5件まで（作るたびに全員へメールが届くため）。管理者には上限が無い', async () => {
    const member = await createTestUser('member')
    for (let i = 0; i < 5; i++) await createPollAsMember(member, pollInput({ title: `連続 ${i + 1}` }), NOW)
    await expect(createPollAsMember(member, pollInput({ title: '6件目' }), NOW)).rejects.toThrow('1日5件まで')
    // 作って消すのを繰り返しても、増やせない（お知らせメールは、もう飛んでいるため）
    const [mine] = (await listPolls(member)).filter((p) => p.createdBy?.id === member.id)
    await deletePollAsManager(member, mine.id)
    await expect(createPollAsMember(member, pollInput({ title: '消したあと' }), NOW)).rejects.toThrow('1日5件まで')
    // 24時間たてば、また作れる
    const tomorrow = new Date(NOW.getTime() + 24 * 60 * 60 * 1000 + 60_000)
    await expect(createPollAsMember(member, pollInput({ title: '翌日' }), tomorrow)).resolves.toEqual(expect.any(String))

    const admin = await createTestUser('admin')
    for (let i = 0; i < 6; i++) await createPollAsMember(admin, pollInput({ title: `管理者 ${i + 1}` }), NOW)
    expect((await listPolls(admin)).filter((p) => p.createdBy?.id === admin.id)).toHaveLength(6)
  })

  it('メンバーが作れる。候補は日時の早い順に並ぶ', async () => {
    const member = await createTestUser('member')
    const id = await createPollAsMember(member, pollInput({ options: ['2027-03-14T13:00', '2027-03-06T19:00'] }), NOW)
    const poll = await getPoll(member, id)
    expect(poll.status).toBe('open')
    expect(poll.createdBy?.id).toBe(member.id)
    expect(poll.options.map((o) => o.startsAt.toISOString())).toEqual(['2027-03-06T19:00:00.000Z', '2027-03-14T13:00:00.000Z'])
  })

  it('何度でも答え直せる（同じ人の回答は1件のまま）', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const [a, b, c] = (await getPoll(owner, id)).options
    await answerPoll(owner, id, { [a.id]: 'yes', [b.id]: 'maybe', [c.id]: 'no' }, '遅れます')
    await answerPoll(owner, id, { [a.id]: 'no', [b.id]: 'yes', [c.id]: 'yes' }, '')
    const poll = await getPoll(owner, id)
    expect(poll.responses).toHaveLength(1)
    expect(poll.responses[0].answers).toEqual({ [a.id]: 'no', [b.id]: 'yes', [c.id]: 'yes' })
    expect(poll.responses[0].comment).toBeNull()
  })

  it('回答を取り消すと、未回答に戻る', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const [a] = (await getPoll(owner, id)).options
    await answerPoll(owner, id, { [a.id]: 'yes' }, '')
    expect((await listPolls(owner)).find((p) => p.id === id)?.answeredByViewer).toBe(true)
    await withdrawAnswer(owner, id)
    expect((await listPolls(owner)).find((p) => p.id === id)?.answeredByViewer).toBe(false)
  })

  it('過ぎた日の締切と、過ぎた日時の候補では作れない。直すときは、変えていない締切と、前からある候補を残せる', async () => {
    const owner = await createTestUser('member')
    await expect(createPollAsMember(owner, pollInput({ deadline: '2027-02-28' }), NOW)).rejects.toThrow('締切に、過ぎた日は選べません')
    await expect(createPollAsMember(owner, pollInput({ options: ['2027-02-28T19:00', '2027-03-06T19:00'] }), NOW)).rejects.toThrow('2027年2月28日(日) 19:00 の候補: 過ぎた日時は入れられません')
    // 今日が締切なら作れる
    const id = await createPollAsMember(owner, pollInput({ deadline: '2027-03-01' }), NOW)

    // 締切と、いちばん早い候補（3月6日）が過ぎたあと
    const later = new Date('2027-03-08T03:00:00Z')
    const added = [...pollInput().options, '2027-03-07T19:00']
    await updatePollAt(owner, id, pollInput({ title: '題名だけ直す', deadline: '2027-03-01' }), await versionOf(owner, id), later)
    expect(await getPoll(owner, id)).toMatchObject({ title: '題名だけ直す', deadline: new Date('2027-03-01T23:59:00.000Z') })
    expect((await getPoll(owner, id)).options).toHaveLength(3)
    await expect(updatePollAt(owner, id, pollInput({ deadline: '2027-03-07' }), await versionOf(owner, id), later)).rejects.toThrow('締切に、過ぎた日は選べません')
    await expect(updatePollAt(owner, id, pollInput({ deadline: '2027-03-01', options: added }), await versionOf(owner, id), later)).rejects.toThrow('2027年3月7日(日) 19:00 の候補: 過ぎた日時は入れられません')
    // 先の日なら、締切も候補も変えられる
    await updatePollAt(owner, id, pollInput({ deadline: '2027-03-20', options: [...pollInput().options, '2027-03-27T19:00'] }), await versionOf(owner, id), later)
    expect(await getPoll(owner, id)).toMatchObject({ deadline: new Date('2027-03-20T23:59:00.000Z') })
    expect((await getPoll(owner, id)).options).toHaveLength(4)
  })

  it('ほかの日程調整の候補には答えられない', async () => {
    const owner = await createTestUser('member')
    const first = await createPollAsMember(owner, pollInput(), NOW)
    const second = await createPollAsMember(owner, pollInput({ title: '別の日程調整' }), NOW)
    const foreign = (await getPoll(owner, second)).options[0]
    await expect(answerPoll(owner, first, { [foreign.id]: 'yes' }, '')).rejects.toThrow(ValidationError)
  })

  it('候補を編集しても、残した候補への回答は消えない', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const [a, b, c] = (await getPoll(owner, id)).options
    await answerPoll(owner, id, { [a.id]: 'yes', [b.id]: 'maybe', [c.id]: 'no' }, '')
    // 2番目の候補を外し、新しい候補を足す
    await updatePollAsManager(owner, id, pollInput({ options: ['2027-03-06T19:00', '2027-03-14T13:00', '2027-03-20T19:00'] }), await versionOf(owner, id))
    const poll = await getPoll(owner, id)
    expect(poll.options).toHaveLength(3)
    expect(poll.options.map((o) => o.id)).toEqual(expect.arrayContaining([a.id, c.id]))
    expect(poll.responses[0].answers).toEqual({ [a.id]: 'yes', [c.id]: 'no' })
  })

  it('終わりの時刻だけを変えても、回答は消えない。始まりを変えると、その候補の回答は消える', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput({ options: ['2027-03-06T13:00/17:00', '2027-03-13T19:00'] }), NOW)
    const [a, b] = (await getPoll(owner, id)).options
    expect([a, b].map(({ endsAt }) => endsAt?.toISOString() ?? null)).toEqual(['2027-03-06T17:00:00.000Z', null])
    await answerPoll(owner, id, { [a.id]: 'yes', [b.id]: 'maybe' }, '')

    // 1つ目の終わりを消し、2つ目に翌日までの終わりを足す
    await updatePollAsManager(owner, id, pollInput({ options: ['2027-03-06T13:00', '2027-03-13T19:00/01:00'] }), await versionOf(owner, id))
    const poll = await getPoll(owner, id)
    expect(poll.options.map(({ id, endsAt }) => [id, endsAt?.toISOString() ?? null])).toEqual([[a.id, null], [b.id, '2027-03-14T01:00:00.000Z']])
    expect(poll.responses[0].answers).toEqual({ [a.id]: 'yes', [b.id]: 'maybe' })

    await updatePollAsManager(owner, id, pollInput({ options: ['2027-03-06T14:00/17:00', '2027-03-13T19:00/01:00'] }), await versionOf(owner, id))
    expect((await getPoll(owner, id)).responses[0].answers).toEqual({ [b.id]: 'maybe' })
  })

  it('時間のボタンに使う「最近の時間」は、終わりのある候補だけを、新しい順に返す', async () => {
    const owner = await createTestUser('member')
    await createPollAsMember(owner, pollInput({ options: ['2027-03-06T10:15/12:45'] }), NOW)
    await createPollAsMember(owner, pollInput({ options: ['2027-03-06T19:07', '2027-03-07T11:15/13:45'] }), NOW)
    const recent = (await listRecentPeriods(owner)).map(({ startsAt, endsAt }) => formatPeriod(startsAt, endsAt, 'time'))
    expect(recent.indexOf('11:15〜13:45')).toBeGreaterThanOrEqual(0)
    expect(recent.indexOf('11:15〜13:45')).toBeLessThan(recent.indexOf('10:15〜12:45'))
    expect(recent).not.toContain('19:07')
  })
})

describe('日程調整の編集', () => {
  it('編集画面を開いたあとに、ほかの人が候補を足していたら、保存しない（足した候補と、そこへの回答を消さない）', async () => {
    const owner = await createTestUser('member')
    const admin = await createTestUser('admin')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const opened = await versionOf(admin, id)
    const options = ['2027-03-06T19:00', '2027-03-13T19:00', '2027-03-20T19:00']

    await updatePollAsManager(owner, id, pollInput({ options: [...options, '2027-03-27T19:00'] }), await versionOf(owner, id))
    const added = (await getPoll(owner, id)).options[3]
    await answerPoll(owner, id, { [added.id]: 'yes' }, '')

    await expect(updatePollAsManager(admin, id, pollInput({ title: '題名だけ直す', options }), opened)).rejects.toThrow('この日程調整が更新されました')
    const poll = await getPoll(owner, id)
    expect(poll.title).toBe('結合テストの日程調整')
    expect(poll.responses[0].answers).toEqual({ [added.id]: 'yes' })
  })

  it('古い画面から、外された候補に答えていたら、残りの候補の分も保存しない（代わりの候補に気づけるように）', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const [a, b] = (await getPoll(owner, id)).options
    await updatePollAsManager(owner, id, pollInput({ options: ['2027-03-06T19:00', '2027-03-27T19:00'] }), await versionOf(owner, id))
    await expect(answerPoll(owner, id, { [a.id]: 'no', [b.id]: 'yes' }, '')).rejects.toThrow('候補の日時が変更されました')
    // 確かめてから書き込むまでの間に外されたときも、保存しない
    expect(await saveResponse(id, owner.id, { [a.id]: 'no', [b.id]: 'yes' }, null)).toBe('changed')
    expect((await getPoll(owner, id)).responses).toEqual([])
  })

  it('編集画面を開いたあとに回答が増えただけなら、保存できる', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const opened = await getPoll(owner, id)
    await answerPoll(owner, id, { [opened.options[0].id]: 'yes' }, '')
    await expect(updatePollAsManager(owner, id, pollInput({ title: '直した題名' }), opened.version)).resolves.toBeUndefined()
  })

  it('答えた候補がすべて外されたら、その人は未回答に戻る（答えの無い「回答済み」を残さない）', async () => {
    const owner = await createTestUser('member')
    const member = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const [a, b] = (await getPoll(owner, id)).options
    await answerPoll(member, id, { [b.id]: 'yes' }, '2番目だけ行けます')
    await answerPoll(owner, id, { [a.id]: 'yes', [b.id]: 'no' }, '')

    // 2番目の候補を外す
    await updatePollAsManager(owner, id, pollInput({ options: ['2027-03-06T19:00', '2027-03-14T13:00'] }), await versionOf(owner, id))
    const poll = await getPoll(owner, id)
    expect(poll.responses.map((r) => r.user.id)).toEqual([owner.id])
    expect((await listPolls(member)).find((p) => p.id === id)?.answeredByViewer).toBe(false)
    expect((await listPolls(owner)).find((p) => p.id === id)?.answeredByViewer).toBe(true)
  })

  it('場所だけ書き換えると、地図の URL も新しい場所のものになる', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const before = await getPoll(owner, id)
    expect(before.locationUrl).toBe(mapSearchUrl('スタジオ梅田'))
    // 編集フォームは、地図の URL を前の値のまま送ってくる
    await updatePollAsManager(owner, id, pollInput({ location: 'スタジオ難波', locationUrl: before.locationUrl }), before.version)
    const moved = await getPoll(owner, id)
    expect(moved.locationUrl).toBe(mapSearchUrl('スタジオ難波'))
    // 選んだ場所の地図は、前の場所と同じ URL でも（同じ建物の別の部屋など）残す
    const map = 'https://maps.app.goo.gl/umeda'
    await updatePollAsManager(owner, id, pollInput({ location: 'スタジオ梅田 A室', locationUrl: map }), moved.version)
    await updatePollAsManager(owner, id, pollInput({ location: 'スタジオ梅田 B室', locationUrl: map }), (await getPoll(owner, id)).version)
    expect(await getPoll(owner, id)).toMatchObject({ location: 'スタジオ梅田 B室', locationUrl: map })
  })
})

describe('日程の確定', () => {
  async function pollWithAnswers() {
    const owner = await createTestUser('member', { name: '作成者' })
    const yes = await createTestUser('member', { name: '参加の人' })
    const maybe = await createTestUser('member', { name: '未定の人' })
    const no = await createTestUser('member', { name: '不参加の人' })
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const [first, second] = (await getPoll(owner, id)).options
    await answerPoll(owner, id, { [first.id]: 'no', [second.id]: 'yes' }, '')
    await answerPoll(yes, id, { [second.id]: 'yes' }, '')
    await answerPoll(maybe, id, { [second.id]: 'maybe' }, '')
    await answerPoll(no, id, { [first.id]: 'yes', [second.id]: 'no' }, '')
    return { owner, yes, maybe, no, id, second }
  }

  it('確定すると予定ができ、その候補への回答が出欠として入る', async () => {
    const { owner, yes, maybe, no, id, second } = await pollWithAnswers()
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: 'スタジオ梅田', booking: 'done' }, await openedBy(owner, id))

    const created = await prisma.activitySchedule.findUniqueOrThrow({ where: { id: schedule.id }, include: { participants: true } })
    expect(created.title).toBe('結合テストの日程調整')
    expect(created.date?.toISOString()).toBe('2027-03-13T19:00:00.000Z')
    expect(created.location).toBe('スタジオ梅田')
    expect(created.userId).toBe(owner.id)
    const statusOf = (userId: string) => created.participants.find((p) => p.userId === userId)?.status
    expect(statusOf(owner.id)).toBe('yes')
    expect(statusOf(yes.id)).toBe('yes')
    expect(statusOf(maybe.id)).toBe('maybe')
    expect(statusOf(no.id)).toBe('no')

    const poll = await getPoll(owner, id)
    expect(poll.status).toBe('decided')
    expect(poll.decidedOptionId).toBe(second.id)
    expect(poll.schedule).toEqual({ kind: 'activity', id: schedule.id })
  })

  it('スタジオの予約がこれからなら、決めた人が担当の準備が、予定と一緒にできる。済みならできない', async () => {
    for (const [booking, expected] of [['todo', ['スタジオの予約']], ['done', []]] as const) {
      const { owner, id, second } = await pollWithAnswers()
      const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: 'スタジオ梅田', booking }, await openedBy(owner, id))
      const tasks = await prisma.scheduleTask.findMany({ where: { activityScheduleId: schedule.id } })
      expect(tasks.map(({ title }) => title)).toEqual(expected)
      for (const task of tasks) expect(task).toMatchObject({ userId: owner.id, doneAt: null })
    }
  })

  it('スタジオの予約を選ばないと、決められない。予定も準備も残らない', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const input = { optionId: second.id, kind: 'activity', title: '予約を選び忘れた練習', location: 'スタジオ梅田' }
    const tasks = await prisma.scheduleTask.count()
    for (const booking of [undefined, '', 'later']) {
      await expect(decidePoll(owner, id, { ...input, booking }, await openedBy(owner, id))).rejects.toThrow('スタジオの予約が「これから」か「済み」かを選んでください')
    }
    expect((await getPoll(owner, id)).status).toBe('open')
    expect(await prisma.activitySchedule.count({ where: { title: input.title } })).toBe(0)
    expect(await prisma.scheduleTask.count()).toBe(tasks)
  })

  it('ライブと、場所が空の練習と、過ぎた日の練習では、予約のことを聞かず、準備も作らない', async () => {
    const nextDay = new Date('2027-03-13T15:00:00Z')
    for (const { now, ...over } of [{ kind: 'event', location: 'ライブハウス', now: NOW }, { kind: 'activity', location: '', now: NOW }, { kind: 'activity', location: 'スタジオ梅田', now: nextDay }]) {
      const { owner, id, second } = await pollWithAnswers()
      const { id: made } = await decidePoll(owner, id, { optionId: second.id, title: '', ...over, booking: 'todo' }, { ...(await openedBy(owner, id)), now })
      expect(await prisma.scheduleTask.count({ where: { OR: [{ activityScheduleId: made }, { eventId: made }] } })).toBe(0)
    }
  })

  it('終わりの時刻も予定に入り、お知らせのメールに載る', async () => {
    const owner = await createTestUser('member')
    await createTestUser('member', { name: 'お知らせを受け取る人', emailNotifications: true })
    const id = await createPollAsMember(owner, pollInput({ options: ['2027-03-06T13:00/17:00'] }), NOW)
    const [option] = (await getPoll(owner, id)).options
    send.mockClear()
    const { kind, id: scheduleId } = await decidePoll(owner, id, { optionId: option.id, kind: 'activity', title: '', location: '' }, await openedBy(owner, id))
    expect(await getSchedule(owner, kind, scheduleId)).toMatchObject({ date: new Date('2027-03-06T13:00:00.000Z'), endsAt: new Date('2027-03-06T17:00:00.000Z') })
    await notifyPollDecided(owner.id, id)
    const mails = send.mock.calls.flatMap(([batch]) => batch as { text: string }[])
    expect(mails.length).toBeGreaterThan(0)
    for (const mail of mails) expect(mail.text).toContain('2027年3月6日(土) 13:00〜17:00')
  })

  it('懇親会のありなしは、触らない編集では残り、予定へ引き継がれる。決めるときに変えられる', async () => {
    const owner = await createTestUser('admin')
    const create = async () => createPollAsMember(owner, pollInput({ afterParty: 'yes' }), NOW)
    const decide = async (id: string, over: Record<string, unknown> = {}) => {
      const [option] = (await getPoll(owner, id)).options
      const { kind, id: scheduleId } = await decidePoll(owner, id, { optionId: option.id, kind: 'event', title: '', location: '', ...over }, await openedBy(owner, id))
      return (await getSchedule(owner, kind, scheduleId)).afterParty
    }
    const [kept, changed, cleared] = [await create(), await create(), await create()]
    expect((await getPoll(owner, kept)).afterParty).toBe(true)
    expect(await decide(kept)).toBe(true)
    expect(await decide(changed, { afterParty: 'no' })).toBe(false)
    expect(await decide(cleared, { afterParty: '' })).toBeNull()

    const id = await create()
    await updatePollAsManager(owner, id, pollInput({ afterParty: '' }), await versionOf(owner, id))
    expect((await getPoll(owner, id)).afterParty).toBeNull()
  })

  it('確定と同時に入った回答は、出欠に取り込まれるか、断られるかのどちらかになる（保存されたのに出欠に無い、にならない）', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const late = await createTestUser('member', { name: '滑り込みの人' })
    const [decided, answered] = await Promise.allSettled([
      decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: '' }, await openedBy(owner, id)),
      answerPoll(late, id, { [second.id]: 'yes' }, ''),
    ])
    if (decided.status !== 'fulfilled') throw decided.reason
    const schedule = await getSchedule(owner, 'activity', decided.value.id)
    const inAttendance = schedule.attendees.some((a) => a.user.id === late.id)
    const inPoll = (await getPoll(owner, id)).responses.some((r) => r.user.id === late.id)
    expect(inPoll).toBe(answered.status === 'fulfilled')
    expect(inAttendance).toBe(inPoll)
  })

  it('決まったお知らせのメールには、確定のときに直した題名と場所が載る', async () => {
    const { owner, id, second } = await pollWithAnswers()
    // 宛先になる人を、このテストの中で用意する（開発用の初期データに頼らない。空のデータベースでも通す）
    await createTestUser('member', { name: 'お知らせを受け取る人', emailNotifications: true })
    send.mockClear()
    await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '3月の定期練習（確定版の題名）', location: 'スタジオ難波', booking: 'done' }, await openedBy(owner, id))
    await notifyPollDecided(owner.id, id)
    const mails = send.mock.calls.flatMap(([batch]) => batch as { text: string }[])
    expect(mails.length).toBeGreaterThan(0)
    for (const mail of mails) {
      expect(mail.text).toContain('3月の定期練習（確定版の題名）')
      expect(mail.text).toContain('場所: スタジオ難波')
      expect(mail.text).not.toContain('場所: スタジオ梅田')
    }
  })

  it('確定して作った予定が削除されたら、予定へのリンクを出さず、削除されたことが分かる', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: '' }, await openedBy(owner, id))
    expect(await getPoll(owner, id)).toMatchObject({ schedule, scheduleDeleted: false })

    await deleteScheduleAsAdmin(admin, 'activity', schedule.id, new Date())
    expect(await getPoll(owner, id)).toMatchObject({ status: 'decided', schedule: null, scheduleDeleted: true })
    expect((await listPolls(owner)).find((p) => p.id === id)).toMatchObject({ schedule: null, scheduleDeleted: true })
  })

  it('決めたあとに予定が削除されたら、受付中に戻して、決め直せる。予定が残っている間は戻せない', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: '' }, await openedBy(owner, id))
    await expect(reopenPoll(owner, id)).rejects.toThrow('受付を再開できるのは')

    await deleteScheduleAsAdmin(admin, 'activity', schedule.id, new Date())
    const answers = (await getPoll(owner, id)).responses.length
    // 作った人でも管理者でもないメンバーは、戻せない
    await expect(reopenPoll(await createTestUser('member'), id)).rejects.toBeInstanceOf(ForbiddenError)
    await reopenPoll(owner, id)
    // 2回目（別のタブで同時に押したとき）は、何も変えずに断る
    await expect(reopenPoll(admin, id)).rejects.toThrow('受付を再開できるのは')
    expect(await getPoll(owner, id)).toMatchObject({ status: 'open', decided: null, schedule: null, scheduleDeleted: false })
    expect((await getPoll(owner, id)).responses).toHaveLength(answers)
    // 別の候補で決め直せる。新しい予定が残っている間は、また戻せない
    const [first] = (await getPoll(owner, id)).options
    const again = await decidePoll(owner, id, { optionId: first.id, kind: 'activity', title: '', location: '' }, await openedBy(owner, id))
    await expect(reopenPoll(owner, id)).rejects.toThrow('受付を再開できるのは')
    expect(await getPoll(owner, id)).toMatchObject({ status: 'decided', schedule: again, scheduleDeleted: false })
  })

  it('ライブの予定として決めたものも、予定が削除されたら戻せる。中止したものだけを戻す呼び方（「AIに頼む」）と、確かめたあとに変わっていたときは、戻さない', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'event', title: '', location: '' }, await openedBy(owner, id))
    await deleteScheduleAsAdmin(admin, 'event', schedule.id, new Date())
    const links = () => prisma.poll.findUniqueOrThrow({ where: { id }, select: { status: true, decidedOptionId: true, eventId: true, activityScheduleId: true } })
    const decided = { status: 'decided', decidedOptionId: second.id, eventId: schedule.id, activityScheduleId: null }

    await expect(reopenPoll(owner, id, { canceledOnly: true })).rejects.toThrow('受付を再開できるのは')
    expect(await links()).toEqual(decided)
    // 確かめたときから変わっていたら（ほかの人が、戻して決め直したあと）、新しい予定へのつながりを消さない
    expect(await markReopened(id, 'decided', new Date(Date.parse(await versionOf(owner, id)) - 1))).toBe(false)
    expect(await links()).toEqual(decided)

    await reopenPoll(owner, id)
    expect(await links()).toEqual({ status: 'open', decidedOptionId: null, eventId: null, activityScheduleId: null })
  })

  it('決めたあとのページと一覧は、予定のいまの題名・日時・場所を出す（回答用のリンクでも）。予定を消すと、日程調整に残った内容に戻り、消されたことが分かる', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    const { shareKey } = await getPoll(owner, id)
    // 決めるときに、題名と場所を直す
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '3月の定期練習（確定版）', location: 'スタジオ難波', afterParty: 'yes', booking: 'done' }, await openedBy(owner, id))
    const decided = { title: '3月の定期練習（確定版）', decided: { startsAt: second.startsAt, endsAt: null }, location: 'スタジオ難波', locationUrl: mapSearchUrl('スタジオ難波'), afterParty: true, schedule }
    expect(await getPoll(owner, id)).toMatchObject(decided)
    expect(await getPollByKey(shareKey)).toMatchObject(decided)

    // 予定を、別の日時と場所に直す
    const date = new Date('2027-03-20T14:00:00.000Z')
    const endsAt = new Date('2027-03-20T17:00:00.000Z')
    await prisma.activitySchedule.update({ where: { id: schedule.id }, data: { title: '直した題名', date, endsAt, location: 'スタジオ心斎橋', locationUrl: null, afterParty: false } })
    const moved = { title: '直した題名', decided: { startsAt: date, endsAt }, location: 'スタジオ心斎橋', locationUrl: null, afterParty: false, schedule, scheduleDeleted: false }
    expect(await getPoll(owner, id)).toMatchObject(moved)
    expect(await getPollByKey(shareKey)).toMatchObject(moved)
    expect((await listPolls(owner)).find((p) => p.id === id)).toMatchObject({ title: '直した題名', decided: { startsAt: date, endsAt }, schedule })
    // 選んだ候補と、候補への回答は、そのまま
    expect(await getPoll(owner, id)).toMatchObject({ status: 'decided', decidedOptionId: second.id, responses: { length: 4 } })

    await deleteScheduleAsAdmin(admin, 'activity', schedule.id, new Date())
    const deleted = { status: 'decided', title: '結合テストの日程調整', decided: { startsAt: second.startsAt, endsAt: null }, location: 'スタジオ梅田', schedule: null, scheduleDeleted: true }
    expect(await getPoll(owner, id)).toMatchObject(deleted)
    expect(await getPollByKey(shareKey)).toMatchObject(deleted)
  })

  it('ライブとして確定すると、ライブの予定ができる', async () => {
    const { owner, yes, id, second } = await pollWithAnswers()
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'event', title: '春ライブ', location: '' }, await openedBy(owner, id))
    expect(schedule.kind).toBe('event')
    const created = await prisma.event.findUniqueOrThrow({ where: { id: schedule.id }, include: { participants: true } })
    expect(created.title).toBe('春ライブ')
    expect(created.participants.find((p) => p.userId === yes.id)?.status).toBe('yes')
    // ライブの予定を直しても、日程調整のページは、予定のいまの題名・日時・場所を出す
    const date = new Date('2027-03-21T18:30:00.000Z')
    await prisma.event.update({ where: { id: schedule.id }, data: { title: '春ライブ（会場変更）', date, locationName: 'ライブハウス心斎橋', locationUrl: null } })
    expect(await getPoll(owner, id)).toMatchObject({ title: '春ライブ（会場変更）', decided: { startsAt: date }, location: 'ライブハウス心斎橋', locationUrl: null, schedule })
  })

  it('同時に確定が押されても、予定は1つしかできない', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    const input = { optionId: second.id, kind: 'activity', title: '二重確定の確認', location: 'スタジオ梅田', booking: 'todo' }
    const version = await versionOf(owner, id)
    const results = await Promise.allSettled([decidePoll(owner, id, input, { baseVersion: version, now: NOW }), decidePoll(admin, id, input, { baseVersion: version, now: NOW })])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
    expect(await prisma.activitySchedule.count({ where: { title: '二重確定の確認' } })).toBe(1)
    expect(await prisma.scheduleTask.count({ where: { activitySchedule: { title: '二重確定の確認' } } })).toBe(1)
  })

  it('決める画面を開いたあとに場所が変わっていたら、古い場所のまま予定を作らない。回答が増えただけなら決められる', async () => {
    const { owner, yes, id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    const opened = await versionOf(admin, id)
    const input = { optionId: second.id, kind: 'activity', title: '場所の変更の確認', location: 'スタジオ梅田', booking: 'done' }
    const options = (await getPoll(owner, id)).options.map(periodValue)
    await updatePollAsManager(owner, id, pollInput({ location: 'スタジオ難波', options }), await versionOf(owner, id))
    await expect(decidePoll(admin, id, input, { baseVersion: opened, now: NOW })).rejects.toThrow('この日程調整が更新されました')
    expect(await prisma.activitySchedule.count({ where: { title: input.title } })).toBe(0)

    // 決めようとした候補が外されたときも、同じように知らせる
    await updatePollAsManager(owner, id, pollInput({ location: 'スタジオ難波', options: options.filter((_, index) => index !== 1) }), await versionOf(owner, id))
    await expect(decidePoll(admin, id, input, { baseVersion: opened, now: NOW })).rejects.toThrow('この日程調整が更新されました')
    await updatePollAsManager(owner, id, pollInput({ location: 'スタジオ難波', options }), await versionOf(owner, id))

    const reopened = await versionOf(admin, id)
    const readded = (await getPoll(owner, id)).options[1]
    await answerPoll(yes, id, { [readded.id]: 'maybe' }, '')
    await expect(decidePoll(admin, id, { ...input, optionId: readded.id, location: 'スタジオ難波' }, { baseVersion: reopened, now: NOW })).resolves.toMatchObject({ kind: 'activity' })
  })

  it('作った人でも管理者でもないメンバーは、確定できない', async () => {
    const { id, second, yes } = await pollWithAnswers()
    await expect(decidePoll(yes, id, { optionId: second.id, kind: 'activity', title: '', location: '' }, await openedBy(yes, id))).rejects.toThrow(ForbiddenError)
    expect((await getPoll(yes, id)).status).toBe('open')
  })

  it('管理者は、ほかの人が作った日程調整を確定できる', async () => {
    const { id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    await expect(decidePoll(admin, id, { optionId: second.id, kind: 'activity', title: '', location: '' }, await openedBy(admin, id))).resolves.toMatchObject({ kind: 'activity' })
  })

  it('確定したあとは、回答も編集も再確定もできない', async () => {
    const { owner, yes, id, second } = await pollWithAnswers()
    await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: '' }, await openedBy(owner, id))
    await expect(answerPoll(yes, id, { [second.id]: 'no' }, '')).rejects.toThrow(ValidationError)
    await expect(updatePollAsManager(owner, id, pollInput(), await versionOf(owner, id))).rejects.toThrow(ValidationError)
    await expect(decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: '' }, await openedBy(owner, id))).rejects.toThrow(ValidationError)
    await expect(cancelPoll(owner, id)).rejects.toThrow(ValidationError)
  })

  it('候補にない日時では確定できない', async () => {
    const { owner, id } = await pollWithAnswers()
    await expect(decidePoll(owner, id, { optionId: 'no-such-option', kind: 'activity', title: '', location: '' }, await openedBy(owner, id))).rejects.toThrow('決める日時を選んでください')
  })
})

describe('中止と再開', () => {
  it('中止すると回答できなくなり、再開すると答えられる', async () => {
    const owner = await createTestUser('member')
    const other = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    const [a] = (await getPoll(owner, id)).options
    await cancelPoll(owner, id)
    await expect(answerPoll(other, id, { [a.id]: 'yes' }, '')).rejects.toThrow(ValidationError)
    await expect(cancelPoll(owner, id)).rejects.toThrow(ValidationError)
    await reopenPoll(owner, id)
    await expect(answerPoll(other, id, { [a.id]: 'yes' }, '')).resolves.toBeUndefined()
  })

  it('ほかのメンバーは中止できない', async () => {
    const owner = await createTestUser('member')
    const other = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), NOW)
    await expect(cancelPoll(other, id)).rejects.toThrow(ForbiddenError)
  })
})
