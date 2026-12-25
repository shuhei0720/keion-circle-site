import { ForbiddenError, ValidationError } from '@/lib/errors'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { answerPoll, cancelPoll, createPollAsMember, decidePoll, getPoll, listPolls, reopenPoll, updatePollAsManager, withdrawAnswer } from '../polls.service'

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
    for (let i = 0; i < 5; i++) await createPollAsMember(member, pollInput({ title: `連続 ${i + 1}` }), new Date())
    await expect(createPollAsMember(member, pollInput({ title: '6件目' }), new Date())).rejects.toThrow('1日に5件まで')
    // 24時間たてば、また作れる
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000 + 60_000)
    await expect(createPollAsMember(member, pollInput({ title: '翌日' }), tomorrow)).resolves.toEqual(expect.any(String))

    const admin = await createTestUser('admin')
    for (let i = 0; i < 6; i++) await createPollAsMember(admin, pollInput({ title: `管理者 ${i + 1}` }), new Date())
    expect((await listPolls(admin)).filter((p) => p.createdBy?.id === admin.id)).toHaveLength(6)
  })

  it('メンバーが作れる。候補は日時の早い順に並ぶ', async () => {
    const member = await createTestUser('member')
    const id = await createPollAsMember(member, pollInput({ options: ['2027-03-14T13:00', '2027-03-06T19:00'] }), new Date())
    const poll = await getPoll(member, id)
    expect(poll.status).toBe('open')
    expect(poll.createdBy?.id).toBe(member.id)
    expect(poll.options.map((o) => o.startsAt.toISOString())).toEqual(['2027-03-06T19:00:00.000Z', '2027-03-14T13:00:00.000Z'])
  })

  it('何度でも答え直せる（同じ人の回答は1件のまま）', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), new Date())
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
    const id = await createPollAsMember(owner, pollInput(), new Date())
    const [a] = (await getPoll(owner, id)).options
    await answerPoll(owner, id, { [a.id]: 'yes' }, '')
    expect((await listPolls(owner)).find((p) => p.id === id)?.answeredByViewer).toBe(true)
    await withdrawAnswer(owner, id)
    expect((await listPolls(owner)).find((p) => p.id === id)?.answeredByViewer).toBe(false)
  })

  it('ほかの日程調整の候補には答えられない', async () => {
    const owner = await createTestUser('member')
    const first = await createPollAsMember(owner, pollInput(), new Date())
    const second = await createPollAsMember(owner, pollInput({ title: '別の日程調整' }), new Date())
    const foreign = (await getPoll(owner, second)).options[0]
    await expect(answerPoll(owner, first, { [foreign.id]: 'yes' }, '')).rejects.toThrow(ValidationError)
  })

  it('候補を編集しても、残した候補への回答は消えない', async () => {
    const owner = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), new Date())
    const [a, b, c] = (await getPoll(owner, id)).options
    await answerPoll(owner, id, { [a.id]: 'yes', [b.id]: 'maybe', [c.id]: 'no' }, '')
    // 2番目の候補を外し、新しい候補を足す
    await updatePollAsManager(owner, id, pollInput({ options: ['2027-03-06T19:00', '2027-03-14T13:00', '2027-03-20T19:00'] }))
    const poll = await getPoll(owner, id)
    expect(poll.options).toHaveLength(3)
    expect(poll.options.map((o) => o.id)).toEqual(expect.arrayContaining([a.id, c.id]))
    expect(poll.responses[0].answers).toEqual({ [a.id]: 'yes', [c.id]: 'no' })
  })
})

describe('日程の確定', () => {
  async function pollWithAnswers() {
    const owner = await createTestUser('member', { name: '作成者' })
    const yes = await createTestUser('member', { name: '参加の人' })
    const maybe = await createTestUser('member', { name: '未定の人' })
    const no = await createTestUser('member', { name: '不参加の人' })
    const id = await createPollAsMember(owner, pollInput(), new Date())
    const [first, second] = (await getPoll(owner, id)).options
    await answerPoll(owner, id, { [first.id]: 'no', [second.id]: 'yes' }, '')
    await answerPoll(yes, id, { [second.id]: 'yes' }, '')
    await answerPoll(maybe, id, { [second.id]: 'maybe' }, '')
    await answerPoll(no, id, { [first.id]: 'yes', [second.id]: 'no' }, '')
    return { owner, yes, maybe, no, id, second }
  }

  it('確定すると予定ができ、その候補への回答が出欠として入る', async () => {
    const { owner, yes, maybe, no, id, second } = await pollWithAnswers()
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: 'スタジオ梅田' })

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

  it('イベントとして確定すると、イベントの予定ができる', async () => {
    const { owner, yes, id, second } = await pollWithAnswers()
    const schedule = await decidePoll(owner, id, { optionId: second.id, kind: 'event', title: '春ライブ', location: '' })
    expect(schedule.kind).toBe('event')
    const created = await prisma.event.findUniqueOrThrow({ where: { id: schedule.id }, include: { participants: true } })
    expect(created.title).toBe('春ライブ')
    expect(created.participants.find((p) => p.userId === yes.id)?.status).toBe('yes')
  })

  it('同時に確定が押されても、予定は1つしかできない', async () => {
    const { owner, id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    const input = { optionId: second.id, kind: 'activity', title: '二重確定の確認', location: '' }
    const results = await Promise.allSettled([decidePoll(owner, id, input), decidePoll(admin, id, input)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
    expect(await prisma.activitySchedule.count({ where: { title: '二重確定の確認' } })).toBe(1)
  })

  it('作った人でも管理者でもないメンバーは、確定できない', async () => {
    const { id, second, yes } = await pollWithAnswers()
    await expect(decidePoll(yes, id, { optionId: second.id, kind: 'activity', title: '', location: '' })).rejects.toThrow(ForbiddenError)
    expect((await getPoll(yes, id)).status).toBe('open')
  })

  it('管理者は、ほかの人が作った日程調整を確定できる', async () => {
    const { id, second } = await pollWithAnswers()
    const admin = await createTestUser('admin')
    await expect(decidePoll(admin, id, { optionId: second.id, kind: 'activity', title: '', location: '' })).resolves.toMatchObject({ kind: 'activity' })
  })

  it('確定したあとは、回答も編集も再確定もできない', async () => {
    const { owner, yes, id, second } = await pollWithAnswers()
    await decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: '' })
    await expect(answerPoll(yes, id, { [second.id]: 'no' }, '')).rejects.toThrow(ValidationError)
    await expect(updatePollAsManager(owner, id, pollInput())).rejects.toThrow(ValidationError)
    await expect(decidePoll(owner, id, { optionId: second.id, kind: 'activity', title: '', location: '' })).rejects.toThrow(ValidationError)
    await expect(cancelPoll(owner, id)).rejects.toThrow(ValidationError)
  })

  it('候補にない日時では確定できない', async () => {
    const { owner, id } = await pollWithAnswers()
    await expect(decidePoll(owner, id, { optionId: 'no-such-option', kind: 'activity', title: '', location: '' })).rejects.toThrow('決める日時を選んでください')
  })
})

describe('中止と再開', () => {
  it('中止すると回答できなくなり、再開すると答えられる', async () => {
    const owner = await createTestUser('member')
    const other = await createTestUser('member')
    const id = await createPollAsMember(owner, pollInput(), new Date())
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
    const id = await createPollAsMember(owner, pollInput(), new Date())
    await expect(cancelPoll(other, id)).rejects.toThrow(ForbiddenError)
  })
})
