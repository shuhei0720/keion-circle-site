import { NotFoundError, ValidationError } from '@/lib/errors'
import { rateLimitKey } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { getSchedule } from '@/features/schedule/schedule.service'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { GUEST_SAVES_PER_HOUR, MAX_GUESTS } from '../guests.logic'
import { saveGuest } from '../guests.repository'
import { deleteGuestAnswer, getPollByKey, listScheduleGuests, saveGuestAnswer } from '../guests.service'
import { answerPoll, cancelPoll, createPollAsMember, decidePoll, getPoll, listPolls, updatePollAsManager } from '../polls.service'
import type { PollDetail } from '../polls.types'

// 作成のお知らせメールを、外へ送らない
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send: jest.fn().mockResolvedValue({ data: [], error: null }) } })) }))

const NOW = new Date()
/** 回数の上限に数えない接続元（テストどうしで数を分け合わないように、上限の試しだけが別の値を使う） */
const LOCAL = 'unknown'
const LIMITED = '203.0.113.36'
const clearLimit = () => prisma.rateLimit.deleteMany({ where: { key: rateLimitKey('poll-guest', LIMITED) } })

let owner: Actor
beforeAll(async () => {
  owner = await createTestUser('admin')
  await clearLimit()
})
afterAll(async () => {
  await clearLimit()
  await cleanUpTestData()
  await prisma.$disconnect()
})

const input = (options: string[]) => ({ title: 'ログインなしの日程調整', description: '', kind: 'activity', location: '', locationUrl: '', deadline: '', options })

async function create(options = ['2037-03-06T19:00', '2037-03-13T19:00']) {
  const id = await createPollAsMember(owner, input(options), NOW)
  const poll = await getPoll(owner, id)
  return { id, key: poll.shareKey, options: poll.options.map((option) => option.id) }
}

/** 登録していない人として答える。choices は候補の順の ○△×（undefined なら選んでいない） */
const answer = ({ key, options }: { key: unknown; options: string[] }, name: unknown, choices: (string | undefined)[], { guestId = null as string | null, comment = '', address = LOCAL } = {}) =>
  saveGuestAnswer(key, { guestId, name, comment, answers: Object.fromEntries(options.map((id, i) => [id, choices[i]])) }, address, NOW)

const decide = ({ id, options }: { id: string; options: string[] }, version: string) => decidePoll(owner, id, { optionId: options[0], title: '練習', kind: 'activity', location: '' }, { baseVersion: version, now: NOW })

const guestNamed = (poll: PollDetail, name: string) => poll.guests.find((guest) => guest.name === name)!

describe('回答用のリンク', () => {
  it('鍵は日程調整ごとに違い、推測できない長さがある', async () => {
    const [a, b] = [await create(), await create()]
    expect(a.key).toMatch(/^[0-9a-f]{32}$/)
    expect(a.key).not.toBe(b.key)
    expect((await getPollByKey(a.key)).id).toBe(a.id)
  })

  it.each(['', '0'.repeat(32), null, { not: '' }])('違う鍵（%j）では開けず、答えられない', async (key) => {
    await expect(getPollByKey(key)).rejects.toThrow(NotFoundError)
    await expect(answer({ key, options: [] }, '佐藤', [])).rejects.toThrow(NotFoundError)
    await expect(deleteGuestAnswer(key, 'x')).rejects.toThrow(NotFoundError)
  })

  it('日程調整の ID では開けない', async () => {
    const { id } = await create()
    await expect(getPollByKey(id)).rejects.toThrow(NotFoundError)
  })
})

describe('登録していない人の回答', () => {
  it('名前を入れて答え、あとから直して、消せる', async () => {
    const poll = await create()
    await answer(poll, ' 佐藤 ', ['yes', 'no'], { comment: '夜だけ' })
    const [saved] = (await getPollByKey(poll.key)).guests
    expect(saved).toMatchObject({ name: '佐藤', comment: '夜だけ', answers: { [poll.options[0]]: 'yes', [poll.options[1]]: 'no' } })
    expect((await listPolls(owner)).find((row) => row.id === poll.id)?.responseCount).toBe(1)

    await answer(poll, '佐藤 健', ['maybe', undefined], { guestId: saved.id })
    expect((await getPollByKey(poll.key)).guests).toEqual([{ id: saved.id, name: '佐藤 健', comment: null, answers: { [poll.options[0]]: 'maybe' } }])

    await deleteGuestAnswer(poll.key, saved.id)
    expect((await getPollByKey(poll.key)).guests).toEqual([])
    await expect(answer(poll, '佐藤', ['yes'], { guestId: saved.id })).rejects.toThrow('この回答は削除されました')
  })

  it('保存した回答の ID と名前を返す（保存の知らせに、名前と、直す所を出す）', async () => {
    const poll = await create()
    const saved = await answer(poll, ' 高田 ', ['yes'])
    expect(saved).toEqual({ id: guestNamed(await getPollByKey(poll.key), '高田').id, name: '高田' })
    expect(await answer(poll, '高田（見学）', ['no'], { guestId: saved.id })).toEqual({ id: saved.id, name: '高田（見学）' })
  })

  it('同じ名前は1件だけ。同時に送っても増えない。直すときに、ほかの人の名前にもできない', async () => {
    const poll = await create()
    const results = await Promise.allSettled([answer(poll, '佐藤 健', ['yes']), answer(poll, '佐藤　健', ['no'])])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    await answer(poll, '鈴木', ['yes'])
    const detail = await getPollByKey(poll.key)
    expect(detail.guests).toHaveLength(2)
    // 同じ名前の回答を直す所へ案内できるように、その回答の ID を返す
    await expect(answer(poll, '佐藤健', ['no'])).rejects.toMatchObject({ message: expect.stringContaining('回答済みです'), guestId: detail.guests.find((guest) => guest.name !== '鈴木')!.id })
    await expect(answer(poll, '佐藤健', ['no'], { guestId: guestNamed(detail, '鈴木').id })).rejects.toThrow('回答済みです')
  })

  it('ログインして答えたメンバーの名前では、答えられない', async () => {
    const poll = await create()
    const member = await createTestUser('member')
    await answerPoll(member, poll.id, { [poll.options[0]]: 'yes' }, '')
    await expect(answer(poll, member.name, ['no'])).rejects.toThrow('ログインして回答済みです')
  })

  it('ほかの日程調整の回答は、直すことも消すこともできない', async () => {
    const [mine, other] = [await create(), await create()]
    await answer(other, '佐藤', ['yes'])
    const [target] = (await getPollByKey(other.key)).guests
    await expect(answer(mine, '書き換え', ['no'], { guestId: target.id })).rejects.toThrow(ValidationError)
    await deleteGuestAnswer(mine.key, target.id)
    expect((await getPollByKey(other.key)).guests).toEqual([target])
  })

  it('1つも選んでいない回答・無くなった候補への回答・名前の無い回答は断る', async () => {
    const poll = await create()
    await expect(answer(poll, '佐藤', [])).rejects.toThrow(ValidationError)
    await expect(answer({ ...poll, options: [...poll.options, 'removed'] }, '佐藤', ['yes', 'yes', 'yes'])).rejects.toThrow('候補の日時が変更されました')
    await expect(answer(poll, ' ', ['yes'])).rejects.toThrow('名前を入力してください')
    expect((await getPollByKey(poll.key)).guests).toEqual([])
  })

  it('受付が終わったら、答えることも消すこともできない。見ることはできる', async () => {
    const poll = await create()
    await answer(poll, '佐藤', ['yes'])
    const [saved] = (await getPollByKey(poll.key)).guests
    await cancelPoll(owner, poll.id)
    await expect(answer(poll, '鈴木', ['yes'])).rejects.toThrow('受付を終了')
    await expect(deleteGuestAnswer(poll.key, saved.id)).rejects.toThrow('受付を終了')
    expect((await getPollByKey(poll.key)).guests).toEqual([saved])
  })

  it('候補を外すと、答えの無くなった人は消える。ほかの候補にも答えた人は残る', async () => {
    const poll = await create()
    await answer(poll, '1つだけの人', [undefined, 'yes'])
    await answer(poll, '両方の人', ['yes', 'no'])
    await updatePollAsManager(owner, poll.id, input(['2037-03-06T19:00', '2037-03-20T19:00']), (await getPoll(owner, poll.id)).version)
    expect((await getPollByKey(poll.key)).guests).toMatchObject([{ name: '両方の人', answers: { [poll.options[0]]: 'yes' } }])
  })

  it(`1つの日程調整に答えられるのは${MAX_GUESTS}人まで。答えた人は、そのあとも直せる`, async () => {
    const poll = await create()
    await prisma.pollGuest.createMany({ data: Array.from({ length: MAX_GUESTS - 1 }, (_, i) => ({ pollId: poll.id, name: `${i}番` })) })
    await answer(poll, '最後の人', ['yes'])
    await expect(answer(poll, 'あふれた人', ['yes'])).rejects.toThrow(`${MAX_GUESTS}人まで`)
    await answer(poll, '最後の人', ['no'], { guestId: guestNamed(await getPollByKey(poll.key), '最後の人').id })
  })

  it('同じ接続元からの保存は、1時間の回数に上限がある。削除には無い', async () => {
    const poll = await create()
    await answer(poll, '佐藤', ['yes'], { address: LIMITED })
    await prisma.rateLimit.update({ where: { key: rateLimitKey('poll-guest', LIMITED) }, data: { count: GUEST_SAVES_PER_HOUR - 1 } })
    await answer(poll, '上限ちょうどの人', ['yes'], { address: LIMITED })
    await expect(answer(poll, '鈴木', ['yes'], { address: LIMITED })).rejects.toThrow('回数が多すぎます')
    const { guests } = await getPollByKey(poll.key)
    expect(guests).toHaveLength(2)
    for (const { id } of guests) await deleteGuestAnswer(poll.key, id)
    expect((await getPollByKey(poll.key)).guests).toEqual([])
  })

  it('画面を開いてから保存するまでに、受付が終わった・候補が無くなったときは、保存しない', async () => {
    const poll = await create()
    const input = (optionId: string) => ({ name: '佐藤', answers: { [optionId]: 'yes' as const }, comment: null })
    expect(await saveGuest(poll.id, null, input('removed'))).toBe('changed')
    await cancelPoll(owner, poll.id)
    expect(await saveGuest(poll.id, null, input(poll.options[0]))).toBe('closed')
    expect((await getPollByKey(poll.key)).guests).toEqual([])
  })

  it('決めるのと同時に送った回答は、予定に入るか、断られるかのどちらかになる', async () => {
    const poll = await create()
    const { version } = await getPoll(owner, poll.id)
    const [decided, saved] = await Promise.allSettled([decide(poll, version), answer(poll, '急ぐ人', ['yes'])])
    expect(decided.status).toBe('fulfilled')
    if (decided.status !== 'fulfilled') return
    expect(await listScheduleGuests(decided.value)).toHaveLength(saved.status === 'fulfilled' ? 1 : 0)
  })
})

describe('メンバーが、ログインせずに答えたとき', () => {
  it('本人がログインして答えると、置き換わる（2人に数えない）', async () => {
    const poll = await create()
    const member = await createTestUser('member')
    await answer(poll, member.name, ['no', 'no'])
    await answer(poll, '登録していない人', ['yes'])
    await answerPoll(member, poll.id, { [poll.options[0]]: 'yes' }, '')
    const after = await getPollByKey(poll.key)
    expect(after.guests.map((guest) => guest.name)).toEqual(['登録していない人'])
    expect(after.responses).toMatchObject([{ user: { id: member.id }, answers: { [poll.options[0]]: 'yes' } }])
  })

  it('決めると、その人の出欠に入る。登録していない人は、予定に名前だけが残る', async () => {
    const poll = await create()
    const member = await createTestUser('member')
    await answer(poll, member.name, ['maybe', 'yes'])
    await answer(poll, '来る人', ['yes', 'no'])
    await answer(poll, '来ない人', ['no', 'yes'])
    await answer(poll, 'その日は選んでいない人', [undefined, 'yes'])
    const schedule = await decide(poll, (await getPoll(owner, poll.id)).version)

    const detail = await getSchedule(owner, schedule.kind, schedule.id)
    expect(detail.attendees.map(({ user, status }) => [user.id, status])).toEqual([[member.id, 'maybe']])
    expect(await listScheduleGuests(schedule)).toEqual([
      { name: '来る人', status: 'yes' },
      { name: '来ない人', status: 'no' },
    ])

    // あとで名簿が変わっても、だれの回答かは変わらない（消えたり、2人に数えたりしない）
    await createTestUser('member', { name: '来る人' })
    await prisma.user.update({ where: { id: member.id }, data: { name: '名前を変えた人' } })
    expect((await listScheduleGuests(schedule)).map((guest) => guest.name)).toEqual(['来る人', '来ない人'])
    expect((await getPoll(owner, poll.id)).responses).toMatchObject([{ user: { id: member.id }, answers: { [poll.options[0]]: 'maybe' } }])
  })

  it('もう答えているメンバーが答え直しても、同じ名前の別の人の回答は消えない', async () => {
    const poll = await create()
    const member = await createTestUser('member')
    await answerPoll(member, poll.id, { [poll.options[0]]: 'yes' }, '')
    await answer(poll, '部の外の田中', ['no'])
    // あとから、名前が同じになった
    await prisma.user.update({ where: { id: member.id }, data: { name: '部の外の田中' } })
    await answerPoll({ ...member, name: '部の外の田中' }, poll.id, { [poll.options[0]]: 'maybe' }, '')
    expect((await getPollByKey(poll.key)).guests).toMatchObject([{ name: '部の外の田中', answers: { [poll.options[0]]: 'no' } }])
  })

  it('ホームと一覧でも、回答済みになる。同じ名前のメンバーが2人いれば、どちらも未回答のまま', async () => {
    const poll = await create()
    const [member, twin] = [await createTestUser('member'), await createTestUser('member')]
    const answered = async (viewer: Actor) => (await listPolls(viewer)).find((row) => row.id === poll.id)
    await answer(poll, member.name, ['yes'])
    expect(await answered(member)).toMatchObject({ answeredByViewer: true, responseCount: 1 })
    expect(await answered(twin)).toMatchObject({ answeredByViewer: false })
    // 名前のほかの項目は、一覧に混ぜない
    expect(await answered(member)).not.toHaveProperty('guestNames')

    await prisma.user.update({ where: { id: twin.id }, data: { name: member.name } })
    const same = { ...twin, name: member.name }
    for (const viewer of [member, same]) expect(await answered(viewer)).toMatchObject({ answeredByViewer: false })
    // どちらの回答か決められないので、本人が答えても、置き換えない
    await answerPoll(same, poll.id, { [poll.options[0]]: 'no' }, '')
    expect((await getPollByKey(poll.key)).guests).toHaveLength(1)
  })

  it('日程調整から作っていない予定には、だれも出ない', async () => {
    expect(await listScheduleGuests({ kind: 'activity', id: 'unknown' })).toEqual([])
  })
})
