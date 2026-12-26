// AI は代役（決まった返事を順に返す）、データベースと各機能の service は本物で、進行と安全装置を確かめる。
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { AppError, ValidationError } from '@/lib/errors'
import { rateLimitKey } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { createPollAsMember } from '@/features/polls/polls.service'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { MAX_REQUESTS_PER_SITE, MAX_REQUESTS_PER_USER, runAssistant } from '../assistant.service'
import type { AssistantEvent, AssistantRequest, HistoryMessage } from '../assistant.types'

const now = new Date('2027-04-01T03:00:00Z')

type Turn = { text?: string; tools?: { name: string; input: Record<string, unknown> }[]; stop?: string }

let toolSeq = 0
const usedToolIds: { actorId: string; id: string }[] = []
const actors: string[] = []

function message(turn: Turn, actorId: string): BetaMessage {
  const content: unknown[] = []
  if (turn.text !== undefined) content.push({ type: 'text', text: turn.text })
  for (const tool of turn.tools ?? []) {
    const id = `toolu_it_${Date.now().toString(36)}_${toolSeq++}`
    usedToolIds.push({ actorId, id })
    content.push({ type: 'tool_use', id, name: tool.name, input: tool.input })
  }
  return { content, stop_reason: turn.stop ?? (turn.tools ? 'tool_use' : 'end_turn') } as unknown as BetaMessage
}

/** 会話の画面の代わり。やり取りを預かって、次の頼みごとのときに送り返す */
function openChat(actor: Actor) {
  if (!actors.includes(actor.id)) actors.push(actor.id)
  const history: HistoryMessage[] = []
  const deferred: string[] = []
  async function send(request: AssistantRequest, turns: Turn[], options: { history?: HistoryMessage[] } = {}) {
    const events: AssistantEvent[] = []
    const seen: { messages: HistoryMessage[]; tools: string[] }[] = []
    const queue = [...turns]
    const sent = options.history ?? structuredClone(history)
    await runAssistant(actor, { history: sent, request }, now, {
      emit: (event) => {
        events.push(event)
        if (event.type === 'history' && !options.history) history.push(event.message)
      },
      defer: (name) => deferred.push(name),
      signal: new AbortController().signal,
      ask: async ({ messages, tools }) => {
        seen.push({ messages: structuredClone(messages), tools: tools.map((t) => t.name) })
        const turn = queue.shift()
        if (!turn) throw new Error('AI の代役の返事が足りません')
        return message(turn, actor.id)
      },
    })
    const confirm = events.find((e) => e.type === 'confirm')
    return { events, seen, confirm, unused: queue.length, done: events.flatMap((e) => (e.type === 'done' ? [e.label] : [])) }
  }
  const say = (text: string, turns: Turn[]) => send({ type: 'message', text }, turns)
  /** 確認の枠の「実行する」「キャンセル」を押す */
  const decide = (approved: boolean) => (confirm: AssistantEvent | undefined, turns: Turn[], options: { history?: HistoryMessage[] } = {}) => {
    if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていません')
    return send({ type: 'decision', approved, digest: confirm.digest }, turns, options)
  }
  return { history, deferred, send, say, approve: decide(true), decline: decide(false) }
}

/** 最後に AI へ返した、道具の結果 */
function lastResults(seen: { messages: HistoryMessage[] }[]) {
  const content = seen.at(-1)?.messages.at(-1)?.content
  if (!Array.isArray(content)) throw new Error('道具の結果がありません')
  return content.flatMap((block) => (block.type === 'tool_result' ? [{ content: String(block.content), isError: block.is_error === true }] : []))
}

async function createActivity(actor: Actor, title: string, date = '2027-04-10T19:00:00Z') {
  return prisma.activitySchedule.create({ data: { title, content: '新曲を合わせます', date: new Date(date), location: 'スタジオ梅田', userId: actor.id }, select: { id: true } })
}

const pollInput = (title: string) => ({ title, kind: 'activity', options: ['2027-05-01T13:00', '2027-05-02T13:00'], location: 'スタジオ難波' })

afterAll(async () => {
  const keys = [...actors.map((id) => rateLimitKey('assistant', id)), ...usedToolIds.map(({ actorId, id }) => rateLimitKey('assistant-run', actorId, id)), rateLimitKey('assistant-site')]
  await prisma.rateLimit.deleteMany({ where: { key: { in: keys } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('自分の出欠', () => {
  it('調べて、答えて、結果を伝える。確認は挟まない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createActivity(admin, 'AI出欠の練習')
    const chat = openChat(member)
    const { events, seen, done, confirm } = await chat.say('次の練習、参加で', [
      { tools: [{ name: 'list_schedules', input: {} }] },
      { tools: [{ name: 'answer_attendance', input: { kind: 'activity', id, status: 'yes' } }] },
      { text: '参加にしました。' },
    ])
    expect(confirm).toBeUndefined()
    expect(done).toEqual(['「AI出欠の練習」（2027年4月10日(土) 19:00）の出欠を「参加」にしました'])
    expect(await prisma.activityParticipant.findMany({ where: { activityScheduleId: id }, select: { userId: true, status: true } })).toEqual([{ userId: member.id, status: 'yes' }])
    // 予定を調べた結果が、AI に渡っている
    expect(JSON.stringify(seen[1].messages)).toContain('AI出欠の練習')
    expect(events.at(-1)).toMatchObject({ type: 'history', message: { role: 'assistant' } })
    expect(chat.history).toHaveLength(6)
  })

  it('終わった予定は変えられず、理由が AI に返る', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI終わった練習', '2027-03-01T19:00:00Z')
    const { seen, done } = await openChat(admin).say('この前の練習、参加で', [{ tools: [{ name: 'answer_attendance', input: { kind: 'activity', id, status: 'yes' } }] }, { text: '変えられませんでした' }])
    expect(done).toEqual([])
    expect(lastResults(seen)).toEqual([{ content: '終わった予定の出欠は変更できません', isError: true }])
  })
})

describe('権限', () => {
  it('メンバーには管理者用の道具を渡さず、名前を挙げて呼ばれても断る', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const { seen, confirm } = await chat.say('予定を登録して', [{ tools: [{ name: 'create_schedule', input: { kind: 'activity', title: 'AI権限なし', date: '2027-05-01T19:00' } }] }, { text: 'できませんでした' }])
    expect(seen[0].tools).toContain('create_poll')
    for (const name of ['create_schedule', 'update_schedule', 'delete_schedule', 'create_report_draft', 'update_post', 'delete_post', 'list_report_drafts']) expect(seen[0].tools).not.toContain(name)
    expect(confirm).toBeUndefined()
    expect(lastResults(seen)).toEqual([{ content: 'この操作は使えません', isError: true }])
    expect(await prisma.activitySchedule.count({ where: { title: 'AI権限なし' } })).toBe(0)
  })

  it('ほかの人が作った日程調整は、確認の枠も出さずに断る', async () => {
    const owner = await createTestUser('member')
    const other = await createTestUser('member')
    const poll = await prisma.poll.create({ data: { title: 'AI他人の日程調整', kind: 'activity', userId: owner.id, options: { create: [{ startsAt: new Date('2027-05-01T13:00:00Z') }] } }, select: { id: true } })
    const { seen, confirm } = await openChat(other).say('中止して', [{ tools: [{ name: 'change_poll_status', input: { id: poll.id, action: 'cancel' } }] }, { text: 'できませんでした' }])
    expect(confirm).toBeUndefined()
    expect(lastResults(seen)[0]).toEqual({ content: 'この日程調整を変更できるのは作った人と管理者だけです', isError: true })
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).status).toBe('open')
  })

  it('下書きの活動報告は、メンバーには存在も知らせない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const post = await prisma.post.create({ data: { title: 'AI秘密の下書き', content: '下書きの中身', youtubeUrls: [], videoUrls: [], images: [], status: 'draft', userId: admin.id }, select: { id: true } })
    const { seen } = await openChat(member).say('これ読んで', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: '見つかりませんでした' }])
    expect(lastResults(seen)).toEqual([{ content: '活動報告が見つかりませんでした', isError: true }])
  })
})

describe('確認の枠', () => {
  const countPolls = (title: string) => prisma.poll.count({ where: { title } })

  it('「実行する」が押されるまで何も作らない。同じ要求が2回届いても、作るのは1回だけ', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const title = 'AI日程調整の確認'
    const first = await chat.say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: pollInput(title) }] }])
    expect(first.confirm).toMatchObject({ changed: false, items: [{ title: '日程調整を作る', warnings: ['メンバー全員にお知らせメールが届きます'] }] })
    expect(first.confirm!.type === 'confirm' && first.confirm!.items[0].rows).toEqual(
      expect.arrayContaining([
        { label: '題名', value: title },
        { label: '候補', value: '2027年5月1日(土) 13:00\n2027年5月2日(日) 13:00' },
      ])
    )
    expect(await countPolls(title)).toBe(0)
    expect(chat.deferred).toEqual([])

    const before = structuredClone(chat.history)
    const digest = first.confirm!.type === 'confirm' ? first.confirm!.digest : ''
    const second = await chat.send({ type: 'decision', approved: true, digest }, [{ text: '作りました' }])
    expect(second.done).toEqual([`日程調整「${title}」を作りました`])
    expect(await countPolls(title)).toBe(1)
    expect(chat.deferred).toEqual(['poll.notifyCreated'])

    // 応答が届かずに、画面がもう一度同じ要求を送った場合
    const again = await chat.send({ type: 'decision', approved: true, digest }, [{ text: 'もう作ってあります' }], { history: before })
    expect(again.done).toEqual([])
    expect(lastResults(again.seen)[0].content).toContain('前に実行を始めた記録がある')
    expect(await countPolls(title)).toBe(1)
    expect(chat.deferred).toHaveLength(1)
  })

  it('「キャンセル」なら行わず、そのことが AI に伝わる', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const title = 'AIやめる日程調整'
    const { confirm } = await chat.say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: pollInput(title) }] }])
    const { seen, done } = await chat.send({ type: 'decision', approved: false, digest: confirm!.type === 'confirm' ? confirm!.digest : '' }, [{ text: 'わかりました' }])
    expect(done).toEqual([])
    expect(lastResults(seen)[0].content).toContain('行っていない')
    expect(await countPolls(title)).toBe(0)
  })

  it('答えずに次のことを頼んだら、行わずに先へ進む', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const title = 'AI放置した日程調整'
    await chat.say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: pollInput(title) }] }])
    const { seen } = await chat.say('やっぱり、メンバーを教えて', [{ text: '6人です' }])
    expect(lastResults(seen)).toHaveLength(1)
    expect(seen[0].messages.at(-1)!.content).toHaveLength(3)
    expect(await countPolls(title)).toBe(0)
  })

  it('見せた内容と違う digest では実行しない（もう一度見せる）', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI消す前の題名')
    const chat = openChat(admin)
    const { confirm } = await chat.say('この予定を消して', [{ tools: [{ name: 'delete_schedule', input: { kind: 'activity', id } }] }])
    // 確認の枠を見ている間に、ほかの人が書き換えた
    await prisma.activitySchedule.update({ where: { id }, data: { title: 'AI書き換わった題名' } })
    const second = await chat.send({ type: 'decision', approved: true, digest: confirm!.type === 'confirm' ? confirm!.digest : '' }, [])
    expect(second.confirm).toMatchObject({ changed: true, items: [{ rows: expect.arrayContaining([{ label: '題名', value: 'AI書き換わった題名' }]) }] })
    expect(await prisma.activitySchedule.count({ where: { id } })).toBe(1)

    const third = await chat.send({ type: 'decision', approved: true, digest: second.confirm!.type === 'confirm' ? second.confirm!.digest : '' }, [{ text: '消しました' }])
    expect(third.done).toEqual(['予定「AI書き換わった題名」を削除しました'])
    expect(await prisma.activitySchedule.count({ where: { id } })).toBe(0)
  })

  it('入力が正しくなければ、確認を出さずに理由を AI へ返す', async () => {
    const admin = await createTestUser('admin')
    const { seen, confirm } = await openChat(admin).say('予定を登録して', [{ tools: [{ name: 'create_schedule', input: { kind: 'activity', title: '日付なし', date: '来週' } }] }, { text: 'いつですか？' }])
    expect(confirm).toBeUndefined()
    expect(lastResults(seen)).toEqual([{ content: '日時は 2027-01-11T19:00 の形で、時刻まで指定してください。時刻が分からなければ、利用者に聞いてください', isError: true }])
  })

  it('確認の要る操作と要らない操作が一緒のときは、両方を枠に並べる。「キャンセル」なら、どちらも行わない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI同時の練習')
    const chat = openChat(admin)
    const tools = [
      { name: 'answer_attendance', input: { kind: 'activity', id, status: 'maybe' } },
      { name: 'update_schedule', input: { kind: 'activity', id, location: 'スタジオ天王寺' } },
    ]
    const { confirm } = await chat.say('場所を変えて、自分は未定で', [{ tools }])
    expect(confirm).toMatchObject({
      items: [{ title: '予定「AI同時の練習」を変更する', rows: [{ label: '場所', value: 'スタジオ梅田 → スタジオ天王寺' }] }],
      also: ['「AI同時の練習」（2027年4月10日(土) 19:00）の出欠を「未定」にする'],
    })
    expect(await prisma.activityParticipant.count({ where: { activityScheduleId: id } })).toBe(0)

    await chat.send({ type: 'decision', approved: false, digest: '' }, [{ text: 'わかりました' }])
    expect(await prisma.activityParticipant.count({ where: { activityScheduleId: id } })).toBe(0)
    expect((await prisma.activitySchedule.findUniqueOrThrow({ where: { id } })).location).toBe('スタジオ梅田')
  })
})

describe('同じものへの操作が、1回の返事に2つ並んだとき', () => {
  it('予定への変更は、両方とも残る（後のほうが、先の変更を元に戻さない）', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI二重の変更')
    const chat = openChat(admin)
    const change = (input: Record<string, unknown>) => ({ name: 'update_schedule', input: { kind: 'activity', id, ...input } })
    const { confirm } = await chat.say('20時からにして、場所は難波に', [{ tools: [change({ date: '2027-04-10T20:00' }), change({ location: 'スタジオ難波' })] }])
    const { done } = await chat.approve(confirm, [{ text: '変えました' }])
    expect(done).toHaveLength(2)
    expect(await prisma.activitySchedule.findUniqueOrThrow({ where: { id }, select: { date: true, location: true } })).toEqual({ date: new Date('2027-04-10T20:00:00Z'), location: 'スタジオ難波' })
  })

  it('候補ごとに分けた回答は、すべて残る', async () => {
    const member = await createTestUser('member')
    const poll = await prisma.poll.create({
      data: { title: 'AI分けた回答', kind: 'activity', userId: member.id, options: { create: [{ startsAt: new Date('2027-05-01T13:00:00Z') }, { startsAt: new Date('2027-05-02T13:00:00Z') }] } },
      select: { id: true, options: { select: { id: true }, orderBy: { startsAt: 'asc' } } },
    })
    const answer = (option: { id: string }, value: string) => ({ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: option.id, value }] } })
    await openChat(member).say('1つ目は○、2つ目は×', [{ tools: [answer(poll.options[0], 'yes'), answer(poll.options[1], 'no')] }, { text: '答えました' }])
    const answers = await prisma.pollAnswer.findMany({ where: { response: { pollId: poll.id } }, select: { optionId: true, value: true } })
    expect(new Map(answers.map((a) => [a.optionId, a.value]))).toEqual(new Map([[poll.options[0].id, 'yes'], [poll.options[1].id, 'no']]))
  })

  it('先の操作で、見せた内容と変わってしまうものは行わない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI食い違う変更')
    const chat = openChat(admin)
    const change = (location: string) => ({ name: 'update_schedule', input: { kind: 'activity', id, location } })
    const { confirm } = await chat.say('場所を変えて', [{ tools: [change('スタジオ難波'), change('スタジオ京橋')] }])
    const { seen, done } = await chat.approve(confirm, [{ text: '確かめます' }])
    expect(done).toHaveLength(1)
    expect(lastResults(seen)[1]).toMatchObject({ content: expect.stringContaining('先に行った操作で内容が変わった'), isError: true })
    expect((await prisma.activitySchedule.findUniqueOrThrow({ where: { id } })).location).toBe('スタジオ難波')
  })
})

describe('実行の結果が画面に届かなかったとき', () => {
  it('作ったあとに「キャンセル」を押しても、「行っていない」とは答えない', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const { confirm } = await chat.say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: pollInput('AI届かなかった結果') }] }])
    const before = structuredClone(chat.history)
    await chat.approve(confirm, [{ text: '作りました' }])
    const { seen } = await chat.decline(confirm, [{ text: '確かめます' }], { history: before })
    expect(lastResults(seen)[0]).toMatchObject({ content: expect.stringContaining('前に実行を始めた記録がある'), isError: true })
  })

  it('決まりに合わずに断られた操作は、送り直しても同じ理由が返る（実行済みとは答えない）', async () => {
    const member = await createTestUser('member')
    for (let i = 0; i < 5; i++) await createPollAsMember(member, { title: `AI上限 ${i}`, kind: 'activity', options: ['2027-05-01T13:00'], description: '', location: '', locationUrl: '', deadline: '' }, now)
    const chat = openChat(member)
    const { confirm } = await chat.say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: pollInput('AI6件目') }] }])
    const before = structuredClone(chat.history)
    for (const history of [undefined, before]) {
      const { seen } = await chat.approve(confirm, [{ text: '作れませんでした' }], history ? { history } : {})
      expect(lastResults(seen)[0]).toMatchObject({ content: expect.stringContaining('1日5件まで'), isError: true })
    }
  })

  it('「実行する」が同時に2つ届いても、作るのは1回だけ', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const { confirm } = await chat.say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: pollInput('AI同時の実行') }] }])
    const history = structuredClone(chat.history)
    await Promise.all([1, 2].map(() => chat.approve(confirm, [{ text: '作りました' }], { history: structuredClone(history) })))
    expect(await prisma.poll.count({ where: { title: 'AI同時の実行' } })).toBe(1)
  })
})

describe('確認の枠に出る内容', () => {
  it('指定された地図の URL も出す（場所の名前だけを見て、知らない先へのリンクを付けない）', async () => {
    const admin = await createTestUser('admin')
    const url = 'https://maps.example/studio'
    const row = { label: '地図の URL', value: url }
    const poll = await openChat(admin).say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: { ...pollInput('AI地図'), location_url: url } }] }])
    expect(poll.confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([row]) }] })
    const schedule = await openChat(admin).say('予定を入れて', [{ tools: [{ name: 'create_schedule', input: { kind: 'activity', title: 'AI地図', date: '2027-05-01T19:00', location: 'スタジオ', location_url: url } }] }])
    expect(schedule.confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([row]) }] })
  })

  it('下書きの本文も、書き換える前に前後を見せる。読んだあとに変わっていたら断る', async () => {
    const admin = await createTestUser('admin')
    const post = await prisma.post.create({ data: { title: 'AI下書き', content: '長い本文。'.repeat(20), youtubeUrls: [], videoUrls: [], images: [], status: 'draft', userId: admin.id }, select: { id: true } })
    const chat = openChat(admin)
    const read = await chat.say('見せて', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: 'こちらです' }])
    const { version } = JSON.parse(lastResults(read.seen)[0].content) as { version: string }
    const edit = { tools: [{ name: 'update_post', input: { id: post.id, version, content: '短い本文' } }] }
    const { confirm } = await chat.say('直して', [edit])
    expect(confirm).toMatchObject({ items: [{ warnings: ['本文が今の半分より短くなります'], rows: [{ label: '前の本文' }, { label: '新しい本文', value: '短い本文' }] }] })

    await prisma.post.update({ where: { id: post.id }, data: { content: 'ほかの人が書いた本文' } })
    const stale = await chat.say('やっぱり直して', [edit, { text: '調べ直します' }])
    expect(stale.confirm).toBeUndefined()
    expect(lastResults(stale.seen).at(-1)).toMatchObject({ content: expect.stringContaining('get_post でもう一度'), isError: true })
    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).content).toBe('ほかの人が書いた本文')
  })

  it.each([
    ['選択肢に無い楽器', 'update_my_profile', { instruments: ['ギター'] }, 'は選べません'],
    ['長すぎる名前', 'update_my_profile', { name: 'あ'.repeat(41) }, '40文字以内'],
    ['時刻の無い候補', 'create_poll', { title: 'AI時刻なし', kind: 'activity', options: ['2027-05-01'] }, '時刻まで指定してください'],
    ['「いいね」の型違い', 'like_post', { id: 'x', liked: 'true' }, ''],
    ['実在しない日付での検索', 'list_schedules', { to: '2027-02-29' }, '実在する日付'],
  ])('%s は、確認を出さずに理由を返す', async (_label, name, input, reason) => {
    const member = await createTestUser('member')
    const { seen, confirm, done } = await openChat(member).say('お願い', [{ tools: [{ name, input }] }, { text: 'できませんでした' }])
    expect(confirm).toBeUndefined()
    expect(done).toEqual([])
    expect(lastResults(seen)[0]).toMatchObject({ content: expect.stringContaining(reason), isError: true })
  })
})

describe('日程調整から活動報告まで', () => {
  it('回答 → 確定 → 報告の下書き → 公開', async () => {
    const admin = await createTestUser('admin', { name: 'AI進行の管理者' })
    const member = await createTestUser('member', { name: 'AI進行のメンバー' })
    const poll = await prisma.poll.create({
      data: { title: 'AI通しの練習', kind: 'activity', location: 'スタジオ梅田', userId: admin.id, options: { create: [{ startsAt: new Date('2027-03-20T13:00:00Z') }, { startsAt: new Date('2027-03-21T13:00:00Z') }] } },
      select: { id: true, options: { select: { id: true }, orderBy: { startsAt: 'asc' } } },
    })
    const [first, second] = poll.options
    const memberChat = openChat(member)
    await memberChat.say('1つ目は参加、2つ目は無理', [
      { tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: first.id, value: 'yes' }, { option_id: second.id, value: 'no' }], comment: '20時から' } }] },
    ]).then(async ({ confirm }) => {
      // ひとことは全員に見えるので、書く前に見せる
      expect(confirm).toMatchObject({ items: [{ rows: [{ label: '回答' }, { label: 'ひとこと', value: '20時から' }], warnings: ['ひとことはメンバー全員に見えます'] }] })
      expect(await prisma.pollResponse.count({ where: { pollId: poll.id } })).toBe(0)
      await memberChat.approve(confirm, [{ text: '答えました' }])
    })
    // 1つだけ変えても、ほかの候補の回答とひとことは残る
    await memberChat.say('2つ目は△にして', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: second.id, value: 'maybe' }] } }] }, { text: '変えました' }])
    const response = await prisma.pollResponse.findFirstOrThrow({ where: { pollId: poll.id, userId: member.id }, include: { answers: true } })
    expect(response.comment).toBe('20時から')
    expect(new Map(response.answers.map((a) => [a.optionId, a.value]))).toEqual(new Map([[first.id, 'yes'], [second.id, 'maybe']]))

    const chat = openChat(admin)
    const decide = await chat.say('1つ目に決めて', [{ tools: [{ name: 'decide_poll', input: { id: poll.id, option_id: first.id } }] }])
    expect(decide.confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([{ label: '回答', value: '参加 1名、未定 0名、不参加 0名' }]) }] })
    const decided = await chat.send({ type: 'decision', approved: true, digest: decide.confirm!.type === 'confirm' ? decide.confirm!.digest : '' }, [{ text: '決めました' }])
    const schedule = JSON.parse(lastResults(decided.seen)[0].content) as { id: string }

    // 下書きは確認なしで作れる。出欠から参加者が入る
    const draft = await chat.say('この練習の報告を下書きして', [{ tools: [{ name: 'create_report_draft', input: { schedule_kind: 'activity', schedule_id: schedule.id } }] }, { text: '作りました' }])
    expect(draft.confirm).toBeUndefined()
    const { id: postId } = JSON.parse(lastResults(draft.seen)[0].content) as { id: string }
    const saved = await prisma.post.findUniqueOrThrow({ where: { id: postId }, include: { participants: true } })
    expect(saved).toMatchObject({ status: 'draft', activityScheduleId: schedule.id })
    expect(saved.content).toContain('AI進行のメンバー')
    expect(saved.participants.map((p) => p.userId)).toEqual([member.id])

    // 公開は確認が要る
    const read = await chat.say('見せて', [{ tools: [{ name: 'get_post', input: { id: postId } }] }, { text: 'こちらです' }])
    const { version } = JSON.parse(lastResults(read.seen)[0].content) as { version: string }
    const youtube = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    const publish = await chat.say('この動画を付けて公開して', [{ tools: [{ name: 'update_post', input: { id: postId, version, youtube_urls: [youtube], publish: true } }] }])
    // 同時に変えたものも、すべて枠に出る
    expect(publish.confirm).toMatchObject({ items: [{ title: '活動報告を公開する', rows: expect.arrayContaining([{ label: '参加者', value: 'AI進行のメンバー' }, { label: 'YouTube', value: youtube }]) }] })
    await chat.send({ type: 'decision', approved: true, digest: publish.confirm!.type === 'confirm' ? publish.confirm!.digest : '' }, [{ text: '公開しました' }])
    expect((await prisma.post.findUniqueOrThrow({ where: { id: postId } })).status).toBe('published')
    expect(chat.deferred).toEqual(['poll.notifyDecided', 'post.syncVideos', 'post.notify'])
  })
})

describe('止まり方', () => {
  const setCount = (key: string, count: number) => {
    const row = { count, resetAt: new Date(now.getTime() + 60_000) }
    return prisma.rateLimit.upsert({ where: { key }, create: { key, ...row }, update: row })
  }

  it('1人の回数は上限ちょうどまで。次からは AI を呼ばずに断る', async () => {
    const member = await createTestUser('member')
    await setCount(rateLimitKey('assistant', member.id), MAX_REQUESTS_PER_USER - 1)
    await expect(openChat(member).say('こんにちは', [{ text: 'はい' }])).resolves.toBeDefined()
    await expect(openChat(member).say('こんにちは', [])).rejects.toThrow('1日の回数の上限に達しました')
  })

  it('サイト全体の回数にも上限がある。同時に送られても超えない', async () => {
    const members = await Promise.all([1, 2, 3].map(() => createTestUser('member')))
    await setCount(rateLimitKey('assistant-site'), MAX_REQUESTS_PER_SITE - 1)
    const results = await Promise.allSettled(members.map((member) => openChat(member).say('こんにちは', [{ text: 'はい' }])))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await prisma.rateLimit.deleteMany({ where: { key: rateLimitKey('assistant-site') } })
  })

  it('AI の返事が空だったら、やり取りに残さずに知らせる', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    await expect(chat.say('a', [{ text: '\n\n' }])).rejects.toThrow('返事が空でした')
    expect(chat.history).toHaveLength(1)
  })

  it('AI が答えを断ったときと、返事が長すぎたときは、利用者に分かる文面で終わる', async () => {
    const member = await createTestUser('member')
    await expect(openChat(member).say('a', [{ stop: 'refusal' }])).rejects.toThrow('答えられません')
    const chat = openChat(member)
    await expect(chat.say('a', [{ text: '途中まで', tools: [{ name: 'list_polls', input: {} }], stop: 'max_tokens' }])).rejects.toThrow(AppError)
    // 途中で切れた道具の呼び出しは、やり取りに残さない
    expect(chat.history.at(-1)).toEqual({ role: 'assistant', content: [{ type: 'text', text: '途中まで' }] })
  })

  it('道具を使い続けたら、いったん区切る。続きから進められる', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const { events, unused } = await chat.say('調べて', Array.from({ length: 12 }, () => ({ tools: [{ name: 'list_polls', input: {} }] })))
    expect(events.at(-1)).toEqual({ type: 'paused' })
    expect(unused).toBe(2)
    const next = await chat.send({ type: 'continue' }, [{ text: '終わりました' }])
    expect(next.unused).toBe(0)
    await expect(chat.send({ type: 'continue' }, [])).rejects.toThrow(ValidationError)
  })
})
