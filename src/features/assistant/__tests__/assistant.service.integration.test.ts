// AI は代役（決まった返事を順に返す）、データベースと各機能の service は本物で、進行と安全装置を確かめる。
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { deleteBackup } from '@/lib/backup-storage'
import { AppError, ValidationError } from '@/lib/errors'
import { rateLimitKey } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { imagePublicBase, videoPublicBase } from '@/lib/storage-urls'
import { backupKey } from '@/features/backup/backup.logic'
import { takeBackupNow } from '@/features/backup/backup.service'
import { createPollAsMember } from '@/features/polls/polls.service'
import { mapSearchUrl } from '@/features/schedule/schedule.logic'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { runAssistant } from '../assistant.service'
import type { AssistantEvent, AssistantRequest, ChatFile, HistoryMessage } from '../assistant.types'
import { FINISHING_TIMES, PERIODS, SITE_WEEK_LIMIT, inputEstimate, type ReplyTokens } from '../usage.logic'
import { countersOf, getUsage, type Origin } from '../usage.service'

// 外の保存先とメールだけを代役にする。gone に入れた写真・動画は、保存先から消えたものとして扱う
const mockGone = new Set<string>()
const mockBackups: { key: string; size: number }[] = []
jest.mock('@/lib/image-storage', () => ({ ...jest.requireActual('@/lib/image-storage'), hasImage: async (url: string) => !mockGone.has(url) }))
jest.mock('@/lib/video-storage', () => ({ ...jest.requireActual('@/lib/video-storage'), findVideoObjectSize: async (key: string) => ([...mockGone].some((url) => url.endsWith(key)) ? null : 1000) }))
jest.mock('@/lib/backup-storage', () => ({
  isBackupPlace: () => true,
  listBackupObjects: async () => mockBackups,
  putBackup: async (key: string, body: Uint8Array) => void mockBackups.push({ key, size: body.length }),
  deleteBackup: jest.fn(),
}))
const mockMail = jest.fn(async () => ({ error: null }))
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send: () => mockMail() } })) }))

// 使用量は本当の時刻でも片付けられるので、本当の時刻が追い付かない先の日にする
const now = new Date('2038-04-01T03:00:00Z')

/** output は、この返事に使ったトークンの数（省くと0）。during は、返事が届く前に起きること */
type Turn = { text?: string; tools?: { name: string; input: Record<string, unknown> }[]; stop?: string; output?: number; during?: (onTokens: (tokens: ReplyTokens) => void) => Promise<void> | void }

let toolSeq = 0
const usedToolIds: { actorId: string; id: string }[] = []

function message(turn: Turn, actorId: string): BetaMessage {
  const content: unknown[] = []
  if (turn.text !== undefined) content.push({ type: 'text', text: turn.text })
  for (const tool of turn.tools ?? []) {
    const id = `toolu_it_${Date.now().toString(36)}_${toolSeq++}`
    usedToolIds.push({ actorId, id })
    content.push({ type: 'tool_use', id, name: tool.name, input: tool.input })
  }
  return { content, stop_reason: turn.stop ?? (turn.tools ? 'tool_use' : 'end_turn'), usage: { input_tokens: 0, output_tokens: turn.output ?? 0 } } as unknown as BetaMessage
}

/** 使用量を数えた行。あとで消す */
const usedCounters = new Set<string>()

/** 会話の画面の代わり。やり取りを預かって、次の頼みごとのときに送り返す */
function openChat(actor: Actor, origin: Origin = { device: null, address: 'unknown' }, onEvent: (event: AssistantEvent) => void = () => {}) {
  for (const { key } of countersOf(actor.id, origin)) usedCounters.add(key)
  const history: HistoryMessage[] = []
  const files: ChatFile[] = []
  const deferred: string[] = []
  async function send(request: AssistantRequest, turns: Turn[], options: { history?: HistoryMessage[]; at?: Date; signal?: AbortSignal } = {}) {
    const events: AssistantEvent[] = []
    const seen: { system: string; messages: HistoryMessage[]; tools: string[] }[] = []
    const queue = [...turns]
    const sent = options.history ?? structuredClone(history)
    await runAssistant(actor, { history: sent, request, files }, options.at ?? now, {
      origin,
      emit: (event) => {
        events.push(event)
        if (event.type === 'history' && !options.history) history.push(event.message)
        onEvent(event)
      },
      defer: (name) => deferred.push(name),
      signal: options.signal ?? new AbortController().signal,
      ask: async ({ system, messages, tools, onTokens }) => {
        seen.push({ system, messages: structuredClone(messages), tools: tools.map((t) => t.name) })
        const turn = queue.shift()
        if (!turn) throw new Error('AI の代役の返事が足りません')
        await turn.during?.(onTokens)
        return message(turn, actor.id)
      },
    })
    const confirm = events.find((e) => e.type === 'confirm')
    // 使用量は、どの頼みのあとにも届く。確かめるのは「使用量の上限」だけ
    return { events: events.filter((e) => e.type !== 'usage'), usage: events.findLast((e) => e.type === 'usage'), seen, confirm, unused: queue.length, done: events.flatMap((e) => (e.type === 'done' ? [e.label] : [])) }
  }
  /** picked は、頼みごとと一緒に選んだ写真と動画 */
  const say = (text: string, turns: Turn[], picked: ChatFile[] = [], options: { at?: Date; signal?: AbortSignal } = {}) => {
    files.push(...picked)
    return send({ type: 'message', text, added: picked.length }, turns, options)
  }
  /** 確認の枠の「実行する」「キャンセル」を押す */
  const decide = (approved: boolean) => (confirm: AssistantEvent | undefined, turns: Turn[], options: { history?: HistoryMessage[]; at?: Date } = {}) => {
    if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていません')
    return send({ type: 'decision', approved, digest: confirm.digest }, turns, options)
  }
  return { history, files, deferred, send, say, approve: decide(true), decline: decide(false) }
}

/** 最後に AI へ返した、道具の結果 */
function lastResults(seen: { messages: HistoryMessage[] }[]) {
  const content = seen.at(-1)?.messages.at(-1)?.content
  if (!Array.isArray(content)) throw new Error('道具の結果がありません')
  return content.flatMap((block) => (block.type === 'tool_result' ? [{ content: String(block.content), isError: block.is_error === true }] : []))
}

async function createActivity(actor: Actor, title: string, date = '2038-04-10T19:00:00Z') {
  return prisma.activitySchedule.create({ data: { title, content: '新曲を合わせます', date: new Date(date), location: 'スタジオ梅田', userId: actor.id }, select: { id: true } })
}

const pollInput = (title: string) => ({ title, kind: 'activity', options: ['2038-05-01T13:00', '2038-05-02T13:00'], location: 'スタジオ難波' })

afterAll(async () => {
  const keys = [...usedCounters, ...usedToolIds.map(({ actorId, id }) => rateLimitKey('assistant-run', actorId, id))]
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
    expect(done).toEqual(['「AI出欠の練習」（2038年4月10日(土) 19:00）の出欠を「参加」にしました'])
    expect(await prisma.activityParticipant.findMany({ where: { activityScheduleId: id }, select: { userId: true, status: true } })).toEqual([{ userId: member.id, status: 'yes' }])
    // 予定を調べた結果が、AI に渡っている
    expect(JSON.stringify(seen[1].messages)).toContain('AI出欠の練習')
    expect(events.at(-1)).toMatchObject({ type: 'history', message: { role: 'assistant' } })
    expect(chat.history).toHaveLength(6)
  })

  it('「やること」には、答えたばかりの予定を入れない（ホームの画面には、しばらく残る）。近い予定には、答えたかに関わらず入れる', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    // 答えた時刻は本物の時計で付くので、頼む時刻も合わせる。予定は、ほかのものが混じっても近い3件に入る近さにする
    const at = new Date()
    const later = (hours: number) => new Date(at.getTime() + hours * 3_600_000).toISOString()
    const answered = await createActivity(admin, 'AI答えた練習', later(10))
    const open = await createActivity(admin, 'AI答えていない練習', later(11))
    const chat = openChat(member)
    await chat.say('参加で', [{ tools: [{ name: 'answer_attendance', input: { kind: 'activity', id: answered.id, status: 'yes' } }] }, { text: '答えました' }], [], { at })
    const { seen } = await chat.say('ほかに答えてないのは？', [{ tools: [{ name: 'get_overview', input: {} }] }, { text: 'これです' }], [], { at })
    const { attendance_to_answer: asked, next_schedules: next } = JSON.parse(lastResults(seen)[0].content)
    const ids = (items: { id: string }[]) => items.map((item) => item.id)
    expect(ids(asked)).toContain(open.id)
    expect(ids(asked)).not.toContain(answered.id)
    expect(ids(next)).toContain(answered.id)
    // ホームの画面は「やること」に出した予定を「次の予定」から外すが、AI には近い3件をそのまま渡す
    expect(ids(next)).toContain(open.id)
  })

  it('終わった予定は変えられず、理由が AI に返る', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI終わった練習', '2038-03-01T19:00:00Z')
    const { seen, done } = await openChat(admin).say('この前の練習、参加で', [{ tools: [{ name: 'answer_attendance', input: { kind: 'activity', id, status: 'yes' } }] }, { text: '変えられませんでした' }])
    expect(done).toEqual([])
    expect(lastResults(seen)).toEqual([{ content: '終わった予定の出欠は変更できません', isError: true }])
  })
})

describe('予定の準備', () => {
  it('管理者が、足して、担当を決める。担当の人が、済みにする', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createActivity(admin, 'AI準備の練習')
    const target = { kind: 'activity', id }
    const chat = openChat(admin)
    const added = await chat.say('スタジオの予約と写真を足して', [{ tools: [{ name: 'add_schedule_tasks', input: { ...target, titles: ['スタジオの予約', '写真の撮影'] } }] }])
    expect(added.confirm).toMatchObject({ items: [{ rows: [{ label: '予定' }, { label: '準備', value: 'スタジオの予約\n写真の撮影' }] }] })
    const { confirm } = await chat.approve(added.confirm, [{ tools: [{ name: 'assign_schedule_task', input: { ...target, task: '写真の撮影', member: member.name } }] }])
    expect(confirm).toMatchObject({ items: [{ rows: [{ label: '予定' }, { label: '準備' }, { label: '担当', value: `未定 → ${member.name}` }], warnings: ['担当になった人にお知らせメールが届きます'] }] })
    expect((await chat.approve(confirm, [{ text: '決めました' }])).done).toEqual([`「写真の撮影」の担当を ${member.name} さんにしました`])
    expect(chat.deferred).toEqual(['schedule.task.notify'])

    // 「何が残ってる？」に、自分の担当の準備と、管理者には担当の決まっていない準備が入る
    const overview = async (user: typeof admin) => JSON.parse(lastResults((await openChat(user).say('何が残ってる？', [{ tools: [{ name: 'get_overview', input: {} }] }, { text: 'これです' }])).seen)[0].content)
    expect(JSON.stringify((await overview(member)).tasks_to_do)).toContain('写真の撮影')
    // 管理者だけの項目は、メンバーには空の一覧でも渡さない（AI が「無い」と答えてしまう）
    for (const key of ['tasks_without_assignee', 'reports_to_write', 'report_drafts', 'fees_overdue', 'song_polls_to_decide']) expect(await overview(member)).not.toHaveProperty(key)
    expect(await overview(member)).toHaveProperty('next_schedules')
    expect(JSON.stringify((await overview(admin)).tasks_without_assignee)).toContain('スタジオの予約')

    const own = openChat(member)
    const finish = await own.say('写真終わった', [{ tools: [{ name: 'get_schedule', input: target }] }, { tools: [{ name: 'finish_schedule_task', input: { ...target, task: '写真の撮影' } }] }])
    expect(JSON.stringify(finish.seen[1].messages)).toContain('スタジオの予約')
    await own.approve(finish.confirm, [{ text: '済みにしました' }])
    expect(await prisma.scheduleTask.findMany({ where: { activityScheduleId: id }, orderBy: { createdAt: 'asc' }, select: { title: true, userId: true, doneAt: true } })).toEqual([
      { title: 'スタジオの予約', userId: null, doneAt: null },
      { title: '写真の撮影', userId: member.id, doneAt: expect.any(Date) },
    ])
  })

  it('メンバーは、空いている準備に自分だけが入れる。できないことは、確認の枠を出さずに断る', async () => {
    const admin = await createTestUser('admin')
    const [member, other] = [await createTestUser('member'), await createTestUser('member')]
    const { id } = await createActivity(admin, 'AI準備の断り')
    await prisma.scheduleTask.createMany({ data: [{ activityScheduleId: id, title: '予約' }, { activityScheduleId: id, title: '写真', userId: other.id }] })
    const ask = async (name: string, input: object) => {
      const { seen, confirm } = await openChat(member).say('お願い', [{ tools: [{ name, input: { kind: 'activity', id, ...input } }] }, { text: 'できませんでした' }])
      expect(confirm).toBeUndefined()
      return lastResults(seen)[0]
    }
    expect(await ask('add_schedule_tasks', { titles: ['片付け'] })).toEqual({ content: 'この操作は使えません', isError: true })
    expect(await ask('assign_schedule_task', { task: '予約', member: other.name })).toEqual({ content: 'ほかの人を担当にできるのは管理者だけです', isError: true })
    expect(await ask('assign_schedule_task', { task: '写真' })).toEqual({ content: 'もう担当がいます。担当を替えるのは管理者だけです', isError: true })
    expect(await ask('finish_schedule_task', { task: '写真' })).toEqual({ content: '済みにできるのは、担当の人と管理者だけです', isError: true })
    expect(await ask('finish_schedule_task', { task: '無い準備' })).toMatchObject({ isError: true })
    const chat = openChat(member)
    const { confirm } = await chat.say('予約は俺がやる', [{ tools: [{ name: 'assign_schedule_task', input: { kind: 'activity', id, task: '予約' } }] }])
    expect(confirm).toMatchObject({ items: [{ warnings: [] }] })
    await chat.approve(confirm, [{ text: '担当にしました' }])
    expect((await prisma.scheduleTask.findFirstOrThrow({ where: { activityScheduleId: id, title: '予約' } })).userId).toBe(member.id)
  })
})

describe('動画に付ける曲', () => {
  it('選べる曲と、付いている曲を調べて足す。始まりの位置が読めない・選べない曲は、確認の枠を出さずに断る', async () => {
    const admin = await createTestUser('admin')
    const songs = JSON.stringify(['AIの曲A', 'AIの曲B'].map((title) => ({ title, sheetUrl: '', youtubeUrl: '', parts: [] })))
    const event = await prisma.event.create({ data: { title: 'AI曲のライブ', content: '', date: new Date('2038-05-01T18:00:00Z'), songs, userId: admin.id }, select: { id: true } })
    const videoUrl = 'https://youtu.be/aaaaaaaaaaa'
    const { id } = await prisma.post.create({
      data: { title: 'AI曲の報告', content: '', status: 'published', youtubeUrls: [videoUrl], userId: admin.id, eventId: event.id, songs: { create: { title: 'AIの曲A', videoUrl, startSeconds: 5, eventId: event.id } } },
      select: { id: true },
    })
    const song = { video: 'YouTube の動画 1', title: 'AIの曲B', start: '4:30' }
    const add = (songs: object[]) => ({ tools: [{ name: 'add_video_songs', input: { id, songs } }] })
    const { seen } = await openChat(admin).say('曲を付けて', [{ tools: [{ name: 'get_post', input: { id } }] }, add([{ ...song, start: '4分30秒' }]), add([{ ...song, title: '別の曲' }]), add([{ ...song, video: '動画 9' }]), add([{ ...song, start: '0:05' }]), { text: 'できませんでした' }])
    const results = seen.flatMap((_, index) => (index === 0 ? [] : [lastResults(seen.slice(0, index + 1))[0]]))
    // 選べる曲には、どのライブの課題曲かも付ける（予定の無い報告では、いちばん近いライブの曲になるため）
    expect(JSON.parse(results[0].content)).toMatchObject({
      videos_list: [{ label: song.video, songs: [{ title: 'AIの曲A', start: '0:05' }] }],
      song_choices: ['AIの曲A', 'AIの曲B'],
      song_choices_from: { title: 'AI曲のライブ', date: '2038年5月1日(土)', path: `/events/${event.id}` },
      edit_path: `/posts/${id}/edit`,
    })
    expect(results.slice(1).map(({ isError }) => isError)).toEqual([true, true, true, true])

    const chat = openChat(admin)
    const { confirm } = await chat.say('4:30 から曲B', [add([song])])
    expect(confirm).toMatchObject({ items: [{ title: '動画に曲を付ける', rows: [{ value: 'AI曲の報告' }, { value: 'YouTube の動画 1　4:30　AIの曲B' }] }] })
    await chat.approve(confirm, [{ text: '付けました' }])
    expect(await prisma.postSong.findMany({ where: { postId: id }, orderBy: { startSeconds: 'asc' }, select: { title: true, startSeconds: true, eventId: true } })).toEqual([
      { title: 'AIの曲A', startSeconds: 5, eventId: event.id },
      { title: 'AIの曲B', startSeconds: 270, eventId: event.id },
    ])
  })

  it('練習の報告で、あとに課題曲のあるライブが無ければ、前のライブの曲になる。そのライブの日付も付く', async () => {
    const admin = await createTestUser('admin')
    const songs = JSON.stringify([{ title: 'AI前の曲', sheetUrl: '', youtubeUrl: '', parts: [] }])
    const event = await prisma.event.create({ data: { title: 'AI前のライブ', content: '', date: new Date('2198-12-01T18:00:00Z'), songs, userId: admin.id }, select: { id: true } })
    const practice = await createActivity(admin, 'AIライブのあとの練習', '2199-01-10T19:00:00Z')
    const post = await prisma.post.create({ data: { title: 'AIあとの報告', content: '', status: 'published', youtubeUrls: ['https://youtu.be/bbbbbbbbbbb'], userId: admin.id, activityScheduleId: practice.id }, select: { id: true } })
    try {
      const { seen } = await openChat(admin).say('曲を付けたい', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: 'お答えします' }])
      expect(JSON.parse(lastResults(seen)[0].content)).toMatchObject({ song_choices: ['AI前の曲'], song_choices_from: { title: 'AI前のライブ', date: expect.stringContaining('2198年12月1日'), path: `/events/${event.id}` } })
    } finally {
      // 遠い先のライブを残すと、ほかのテストの「あとにライブが無い」が成り立たなくなる
      await prisma.post.delete({ where: { id: post.id } })
      await prisma.event.delete({ where: { id: event.id } })
    }
  })
})

describe('ほかの人の出欠', () => {
  it('管理者が頼むと、確認の枠に「前 → 後」が出て、実行すると入る。未回答に戻すことはできない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createActivity(admin, 'AI代わりの練習')
    const input = { kind: 'activity', id, member: member.name, status: 'yes' }
    const chat = openChat(admin)
    const { confirm } = await chat.say('参加って言ってた', [{ tools: [{ name: 'set_member_attendance', input }] }])
    expect(confirm).toMatchObject({ items: [{ rows: [{ label: '予定' }, { label: 'メンバー', value: member.name }, { label: '出欠', value: '未回答 → 参加' }] }] })
    const answers = () => prisma.activityParticipant.findMany({ where: { activityScheduleId: id }, select: { userId: true, status: true } })
    expect(await answers()).toEqual([])
    const { done } = await chat.send({ type: 'decision', approved: true, digest: confirm!.type === 'confirm' ? confirm!.digest : '' }, [{ text: '入れました' }])
    expect(done).toEqual([`「AI代わりの練習」の ${member.name} さんの出欠を「参加」にしました`])
    expect(await answers()).toEqual([{ userId: member.id, status: 'yes' }])

    const { seen } = await openChat(admin).say('取り消して', [{ tools: [{ name: 'set_member_attendance', input: { ...input, status: 'clear' } }] }, { text: 'できませんでした' }])
    expect(lastResults(seen)[0]).toMatchObject({ isError: true })
    expect(await answers()).toHaveLength(1)
  })

  it('終わった予定と、もうその答えになっている人は、確認の枠を出さずに断る。メンバーには使えない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const past = await createActivity(admin, 'AI代わりの終わった練習', '2038-03-01T19:00:00Z')
    const next = await createActivity(admin, 'AI代わりの次の練習')
    await prisma.activityParticipant.create({ data: { activityScheduleId: next.id, userId: member.id, status: 'yes' } })
    const ask = async (actor: Actor, id: string) => {
      const { seen, confirm } = await openChat(actor).say('参加って言ってた', [{ tools: [{ name: 'set_member_attendance', input: { kind: 'activity', id, member: member.name, status: 'yes' } }] }, { text: 'できませんでした' }])
      expect(confirm).toBeUndefined()
      return lastResults(seen)
    }
    expect(await ask(admin, past.id)).toEqual([{ content: '終わった予定の出欠は変更できません', isError: true }])
    expect(await ask(admin, next.id)).toEqual([{ content: `${member.name} さんの出欠は、もう「参加」になっています`, isError: true }])
    expect(await ask(member, next.id)).toEqual([{ content: 'この操作は使えません', isError: true }])
    // 同じ名前の人が2人いると、どちらか決められない
    await prisma.user.update({ where: { id: (await createTestUser('member')).id }, data: { name: member.name } })
    expect(await ask(admin, next.id)).toEqual([{ content: expect.stringContaining('という名前のメンバーが2人いて、見分けられません'), isError: true }])
  })
})

const WRITE_TOOLS = [
  'add_schedule_tasks',
  'add_song_candidates',
  'add_video_songs',
  'answer_attendance',
  'answer_poll',
  'assign_schedule_task',
  'change_poll_status',
  'comment_on_post',
  'comment_on_schedule',
  'create_fee_sheet',
  'create_poll',
  'create_report',
  'create_schedule',
  'create_song_poll',
  'decide_poll',
  'decide_songs',
  'finish_schedule_task',
  'join_event_song',
  'join_song_part',
  'like_post',
  'reopen_song_poll',
  'send_password_mail',
  'set_member_attendance',
  'set_my_avatar',
  'settle_fee',
  'take_backup',
  'update_my_profile',
  'update_poll',
  'update_post',
  'update_schedule',
  'update_song_poll',
  'vote_songs',
]

describe('権限', () => {
  it('メンバーには管理者用の道具を渡さず、名前を挙げて呼ばれても断る', async () => {
    const member = await createTestUser('member')
    const chat = openChat(member)
    const { seen, confirm } = await chat.say('予定を登録して', [{ tools: [{ name: 'create_schedule', input: { kind: 'activity', title: 'AI権限なし', date: '2038-05-01T19:00' } }] }, { text: 'できませんでした' }])
    expect(seen[0].tools).toContain('create_poll')
    for (const name of ['create_schedule', 'update_schedule', 'set_member_attendance', 'create_report', 'update_post', 'add_video_songs', 'list_report_drafts', 'list_videos', 'get_backup', 'take_backup', 'create_song_poll', 'update_song_poll', 'decide_songs', 'reopen_song_poll', 'create_fee_sheet']) expect(seen[0].tools).not.toContain(name)
    expect(confirm).toBeUndefined()
    expect(lastResults(seen)).toEqual([{ content: 'この操作は使えません', isError: true }])
    expect(await prisma.activitySchedule.count({ where: { title: 'AI権限なし' } })).toBe(0)
  })

  it('手順書には、その役割が持っていない道具の名前を書かない', async () => {
    const first = async (role: 'member' | 'admin' | 'site_admin') => (await openChat(await createTestUser(role)).say('こんにちは', [{ text: 'どうも' }])).seen[0]
    const [member, admin, siteAdmin] = [await first('member'), await first('admin'), await first('site_admin')]
    for (const { system, tools } of [member, admin, siteAdmin]) {
      for (const name of siteAdmin.tools.filter((tool) => !tools.includes(tool))) expect(system).not.toContain(name)
    }
    // 持っている道具の進め方は、書いてある
    expect(admin.system).toContain('create_report')
    expect(siteAdmin.system).toContain('take_backup')
    expect(member.system).toContain('ask_user')
  })

  it('バックアップの道具は、サイト管理者にだけ渡す。消す道具は、だれにも渡さない', async () => {
    const tools = async (role: 'admin' | 'site_admin') => (await openChat(await createTestUser(role)).say('こんにちは', [{ text: 'どうも' }])).seen[0].tools
    expect(await tools('admin')).not.toContain('take_backup')
    const all = await tools('site_admin')
    expect(all).toEqual(expect.arrayContaining(['get_backup', 'take_backup', 'create_report', 'set_my_avatar']))
    // 書き込む道具は、ここに挙げたものだけ。足すときは、消したり外したりするものでないかを確かめる（docs/adr/0006-assistant-never-deletes.md）
    const read = /^(list|get|search|copy|find|ask)_/
    expect(all.filter((name) => !read.test(name)).sort()).toEqual(WRITE_TOOLS)
  })

  it('ほかの人が作った日程調整は、確認の枠も出さずに断る', async () => {
    const owner = await createTestUser('member')
    const other = await createTestUser('member')
    const poll = await prisma.poll.create({ data: { title: 'AI他人の日程調整', kind: 'activity', userId: owner.id, options: { create: [{ startsAt: new Date('2038-05-01T13:00:00Z') }] } }, select: { id: true } })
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

  it('活動報告を、ことばで探せる。もとの予定の課題曲でも見つかり、一致した所を返す', async () => {
    const admin = await createTestUser('admin')
    const event = await prisma.event.create({ data: { title: 'AI検索のライブ', content: '', userId: admin.id, songs: JSON.stringify([{ title: 'AI検索のロビンソン', sheetUrl: '', youtubeUrl: '', parts: [] }]) }, select: { id: true } })
    const post = await prisma.post.create({ data: { title: 'AI検索の報告', content: '', youtubeUrls: [], videoUrls: [], images: [], status: 'published', userId: admin.id, eventId: event.id }, select: { id: true } })
    const { seen } = await openChat(await createTestUser('member')).say('あの曲をやった日は？', [{ tools: [{ name: 'list_posts', input: { query: 'ai検索のろびんそん' } }] }, { text: 'この日です' }])
    expect(JSON.parse(lastResults(seen)[0].content)).toMatchObject({ total: 1, posts: [{ id: post.id, path: `/posts/${post.id}`, title: 'AI検索の報告', matched: ['課題曲: AI検索のロビンソン'] }] })

    // 編集画面の path は、管理者にだけ渡す
    const read = async (actor: Actor) => JSON.parse(lastResults((await openChat(actor).say('読んで', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: 'こちらです' }])).seen)[0].content)
    expect(await read(await createTestUser('member'))).not.toHaveProperty('edit_path')
    expect(await read(admin)).toMatchObject({ edit_path: `/posts/${post.id}/edit` })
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
        { label: '候補', value: '2038年5月1日(土) 13:00\n2038年5月2日(日) 13:00' },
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
    const { id } = await createActivity(admin, 'AI変える前の題名')
    const chat = openChat(admin)
    const { confirm } = await chat.say('場所を難波にして', [{ tools: [{ name: 'update_schedule', input: { kind: 'activity', id, location: 'スタジオ難波' } }] }])
    // 確認の枠を見ている間に、ほかの人が書き換えた
    await prisma.activitySchedule.update({ where: { id }, data: { title: 'AI書き換わった題名' } })
    const second = await chat.send({ type: 'decision', approved: true, digest: confirm!.type === 'confirm' ? confirm!.digest : '' }, [])
    expect(second.confirm).toMatchObject({ changed: true, items: [{ title: '予定「AI書き換わった題名」を変更する' }] })
    expect((await prisma.activitySchedule.findUniqueOrThrow({ where: { id } })).location).toBe('スタジオ梅田')

    const third = await chat.send({ type: 'decision', approved: true, digest: second.confirm!.type === 'confirm' ? second.confirm!.digest : '' }, [{ text: '変えました' }])
    expect(third.done).toEqual(['予定「AI書き換わった題名」を変更しました'])
    // 場所が変わったので、メンバーに知らせる
    expect(chat.deferred).toHaveLength(1)
    expect(await prisma.activitySchedule.findUniqueOrThrow({ where: { id }, select: { title: true, location: true } })).toEqual({ title: 'AI書き換わった題名', location: 'スタジオ難波' })
  })

  it('「何時から何時」で、日程調整と予定を作れる。終わりだけを変えても、回答は消えない', async () => {
    const admin = await createTestUser('admin')
    const chat = openChat(admin)
    const approve = async (tool: { name: string; input: Record<string, unknown> }) => {
      const { confirm } = await chat.say('お願い', [{ tools: [tool] }])
      if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていない')
      await chat.send({ type: 'decision', approved: true, digest: confirm.digest }, [{ text: 'できました' }])
      return confirm.items[0].rows
    }
    const title = 'AI何時から何時'
    expect(await approve({ name: 'create_poll', input: { ...pollInput(title), options: ['2038-05-01T13:00/17:00', '2038-05-02T22:00/01:00'] } })).toContainEqual({ label: '候補', value: '2038年5月1日(土) 13:00〜17:00\n2038年5月2日(日) 22:00〜翌1:00' })
    const poll = await prisma.poll.findFirstOrThrow({ where: { title }, include: { options: { orderBy: { startsAt: 'asc' } } } })
    expect(poll.options.map(({ endsAt }) => endsAt?.toISOString())).toEqual(['2038-05-01T17:00:00.000Z', '2038-05-03T01:00:00.000Z'])
    await prisma.pollAnswer.create({ data: { optionId: poll.options[0].id, value: 'yes', responseId: (await prisma.pollResponse.create({ data: { pollId: poll.id, userId: admin.id } })).id } })
    expect(await approve({ name: 'update_poll', input: { id: poll.id, options: ['2038-05-01T13:00/18:00', '2038-05-02T22:00/01:00'] } })).toEqual([{ label: '候補', value: expect.stringContaining('2038年5月1日(土) 13:00〜17:00 → 2038年5月1日(土) 13:00〜18:00') }])
    expect(await prisma.pollAnswer.count({ where: { optionId: poll.options[0].id } })).toBe(1)
    const refused = await chat.say('始まりを変えて', [{ tools: [{ name: 'update_poll', input: { id: poll.id, options: ['2038-05-01T14:00/18:00', '2038-05-02T22:00/01:00'] } }] }, { text: 'できませんでした' }])
    expect(refused.confirm).toBeUndefined()

    await approve({ name: 'create_schedule', input: { kind: 'activity', title: `${title}の予定`, date: '2038-05-08T13:00', end_time: '17:00' } })
    const made = await prisma.activitySchedule.findFirstOrThrow({ where: { title: `${title}の予定` } })
    expect(made.endsAt?.toISOString()).toBe('2038-05-08T17:00:00.000Z')
    expect(await approve({ name: 'update_schedule', input: { kind: 'activity', id: made.id, end_time: '18:00' } })).toEqual([{ label: '日時', value: '2038年5月8日(土) 13:00〜17:00 → 2038年5月8日(土) 13:00〜18:00' }])
    expect((await prisma.activitySchedule.findUniqueOrThrow({ where: { id: made.id } })).endsAt?.toISOString()).toBe('2038-05-08T18:00:00.000Z')
  })

  it('締切と終わりの時刻は、空文字で無くせる（画面の「消す」と同じ）', async () => {
    const admin = await createTestUser('admin')
    const chat = openChat(admin)
    const approve = async (tool: { name: string; input: Record<string, unknown> }) => {
      const { confirm } = await chat.say('お願い', [{ tools: [tool] }])
      if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていない')
      await chat.send({ type: 'decision', approved: true, digest: confirm.digest }, [{ text: 'できました' }])
      return confirm.items[0].rows
    }
    const title = 'AI締切を無くす'
    await approve({ name: 'create_poll', input: { ...pollInput(title), deadline: '2038-04-20' } })
    const poll = await prisma.poll.findFirstOrThrow({ where: { title } })
    expect(poll.deadline).not.toBeNull()
    expect(await approve({ name: 'update_poll', input: { id: poll.id, deadline: '' } })).toEqual([{ label: '締切', value: '2038年4月20日(火) → （なし）' }])
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).deadline).toBeNull()

    await approve({ name: 'create_song_poll', input: { title: `${title}（曲）`, deadline: '2038-04-20' } })
    const songPoll = await prisma.songPoll.findFirstOrThrow({ where: { title: `${title}（曲）` } })
    expect(songPoll.deadline).not.toBeNull()
    expect(await approve({ name: 'update_song_poll', input: { id: songPoll.id, deadline: '' } })).toEqual([{ label: '締切', value: '2038年4月20日(火) → （なし）' }])
    expect((await prisma.songPoll.findUniqueOrThrow({ where: { id: songPoll.id } })).deadline).toBeNull()

    await approve({ name: 'create_schedule', input: { kind: 'activity', title: `${title}の予定`, date: '2038-05-08T13:00', end_time: '17:00' } })
    const made = await prisma.activitySchedule.findFirstOrThrow({ where: { title: `${title}の予定` } })
    expect(await approve({ name: 'update_schedule', input: { kind: 'activity', id: made.id, end_time: '' } })).toEqual([{ label: '日時', value: '2038年5月8日(土) 13:00〜17:00 → 2038年5月8日(土) 13:00' }])
    expect((await prisma.activitySchedule.findUniqueOrThrow({ where: { id: made.id } })).endsAt).toBeNull()
  })

  it('懇親会のありなしを入れられる。言われなかったときは変えず、未定にも戻せる', async () => {
    const admin = await createTestUser('admin')
    const chat = openChat(admin)
    const approve = async (tool: { name: string; input: Record<string, unknown> }) => {
      const { confirm } = await chat.say('お願い', [{ tools: [tool] }])
      if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていない')
      await chat.send({ type: 'decision', approved: true, digest: confirm.digest }, [{ text: 'できました' }])
      return confirm.items[0].rows
    }
    const title = 'AI懇親会'
    const party = (value: string) => ({ label: '懇親会', value })
    expect(await approve({ name: 'create_poll', input: { ...pollInput(title), after_party: 'yes' } })).toContainEqual(party('あり'))
    const poll = await prisma.poll.findFirstOrThrow({ where: { title }, include: { options: true } })
    expect(poll.afterParty).toBe(true)
    await approve({ name: 'update_poll', input: { id: poll.id, location: 'スタジオ天王寺' } })
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).afterParty).toBe(true)
    expect(await approve({ name: 'decide_poll', input: { id: poll.id, option_id: poll.options[0].id, studio_booking: 'done' } })).toContainEqual(party('あり'))
    const made = await prisma.activitySchedule.findFirstOrThrow({ where: { title } })
    expect(made.afterParty).toBe(true)
    expect(await approve({ name: 'update_schedule', input: { kind: 'activity', id: made.id, after_party: 'undecided' } })).toEqual([party('あり → 未定')])
    expect((await prisma.activitySchedule.findUniqueOrThrow({ where: { id: made.id } })).afterParty).toBeNull()
  })

  it('過ぎた日に決めるときは、スタジオの予約を渡されても使わず、準備を作っていないと AI へ返す', async () => {
    const admin = await createTestUser('admin')
    const poll = await prisma.poll.create({
      data: { title: '終わった練習', kind: 'activity', location: 'スタジオ梅田', userId: admin.id, options: { create: { startsAt: new Date('2038-03-20T13:00:00Z') } } },
      select: { id: true, options: { select: { id: true } } },
    })
    const chat = openChat(admin)
    const at = new Date('2038-03-21T03:00:00Z')
    const { confirm } = await chat.say('決めて。予約はこれから', [{ tools: [{ name: 'decide_poll', input: { id: poll.id, option_id: poll.options[0].id, studio_booking: 'todo' } }] }], [], { at })
    if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていない')
    expect(confirm.items[0].rows.map((row) => row.label)).not.toContain('スタジオの予約')
    const { seen } = await chat.send({ type: 'decision', approved: true, digest: confirm.digest }, [{ text: '決めました' }], { at })
    const made = JSON.parse(lastResults(seen)[0].content) as { id: string; booking_task: boolean }
    expect(made.booking_task).toBe(false)
    expect(await prisma.scheduleTask.count({ where: { activityScheduleId: made.id } })).toBe(0)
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
      items: [{ title: '予定「AI同時の練習」を変更する', rows: [{ label: '場所', value: 'スタジオ梅田 → スタジオ天王寺' }], warnings: ['メンバー全員にお知らせメールが届きます'] }],
      also: ['「AI同時の練習」（2038年4月10日(土) 19:00）の出欠を「未定」にする'],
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
    const { confirm } = await chat.say('20時からにして、場所は難波に', [{ tools: [change({ date: '2038-04-10T20:00' }), change({ location: 'スタジオ難波' })] }])
    const { done } = await chat.approve(confirm, [{ text: '変えました' }])
    expect(done).toHaveLength(2)
    expect(await prisma.activitySchedule.findUniqueOrThrow({ where: { id }, select: { date: true, location: true } })).toEqual({ date: new Date('2038-04-10T20:00:00Z'), location: 'スタジオ難波' })
  })

  it('候補ごとに分けた回答は、すべて残る', async () => {
    const member = await createTestUser('member')
    const poll = await prisma.poll.create({
      data: { title: 'AI分けた回答', kind: 'activity', userId: member.id, options: { create: [{ startsAt: new Date('2038-05-01T13:00:00Z') }, { startsAt: new Date('2038-05-02T13:00:00Z') }] } },
      select: { id: true, options: { select: { id: true }, orderBy: { startsAt: 'asc' } } },
    })
    const answer = (option: { id: string }, value: string) => ({ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: option.id, value }] } })
    await openChat(member).say('1つ目は○、2つ目は×', [{ tools: [answer(poll.options[0], 'yes'), answer(poll.options[1], 'no')] }, { text: '答えました' }])
    const answers = await prisma.pollAnswer.findMany({ where: { response: { pollId: poll.id } }, select: { optionId: true, value: true } })
    expect(new Map(answers.map((a) => [a.optionId, a.value]))).toEqual(new Map([[poll.options[0].id, 'yes'], [poll.options[1].id, 'no']]))
  })

  it('日程調整のコメントは、AI からは消せない（確認の枠を出さずに断る）', async () => {
    const member = await createTestUser('member')
    const poll = await prisma.poll.create({ data: { title: 'AIコメント', kind: 'activity', userId: member.id, options: { create: { startsAt: new Date('2038-05-01T13:00:00Z') } } }, select: { id: true, options: { select: { id: true } } } })
    await prisma.pollResponse.create({ data: { pollId: poll.id, userId: member.id, comment: '遅れます', answers: { create: { optionId: poll.options[0].id, value: 'yes' } } } })
    // 画面に出ない文字（幅の無い空白）だけのコメントも、消すのと同じ
    for (const comment of ['', '  ', null, '\u200b', ' \u200b\u3000']) {
      const { seen, confirm } = await openChat(member).say('コメントを消して', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, comment } }] }, { text: 'できません' }])
      expect(confirm).toBeUndefined()
      expect(lastResults(seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining('コメントを消すことは、ここではできません') })
    }
    // 回答と一緒に空のコメントが来たときは、回答だけを変える呼び方を伝える
    const withAnswer = await openChat(member).say('× にして', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: poll.options[0].id, value: 'no' }], comment: '' } }] }, { text: 'できません' }])
    expect(lastResults(withAnswer.seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining('回答だけを変えるなら、comment を省いて呼び直してください') })
    // 何も変わらない呼び出しに「回答しました」と返さない
    for (const [input, reason] of [[{ answers: [] }, 'answers か comment を指定してください'], [{ comment: 5 }, 'comment は、文字で指定してください']] as const) {
      const { seen } = await openChat(member).say('お願い', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, ...input } }] }, { text: 'できません' }])
      expect(lastResults(seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining(reason) })
    }
    expect(await prisma.pollResponse.findFirstOrThrow({ where: { pollId: poll.id, userId: member.id }, select: { comment: true, answers: { select: { value: true } } } })).toEqual({ comment: '遅れます', answers: [{ value: 'yes' }] })
    // 書き換えるのはできる
    const chat = openChat(member)
    const { confirm } = await chat.say('コメントを直して', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, comment: '行けます' } }] }])
    await chat.approve(confirm, [{ text: '直しました' }])
    expect((await prisma.pollResponse.findFirstOrThrow({ where: { pollId: poll.id, userId: member.id } })).comment).toBe('行けます')
  })

  it('何も変わらない回答と、受付の終わった日程調整への回答は、確認の枠を出さずに断る。画面に出ない文字だけのコメントは、保存しない', async () => {
    const member = await createTestUser('member')
    const poll = await prisma.poll.create({ data: { title: 'AI変わらない回答', kind: 'activity', userId: member.id, options: { create: { startsAt: new Date('2038-05-01T13:00:00Z') } } }, select: { id: true, options: { select: { id: true } } } })
    await prisma.pollResponse.create({ data: { pollId: poll.id, userId: member.id, answers: { create: { optionId: poll.options[0].id, value: 'yes' } } } })
    const refused = async (input: Record<string, unknown>, reason: string) => {
      const { seen, confirm } = await openChat(member).say('お願い', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, ...input } }] }, { text: 'できません' }])
      expect(confirm).toBeUndefined()
      expect(lastResults(seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining(reason) })
    }
    const saved = () => prisma.pollResponse.findFirstOrThrow({ where: { pollId: poll.id, userId: member.id }, select: { comment: true, answers: { select: { value: true } } } })
    // コメントの無い人の、空のコメントだけ（消すものが無い）
    for (const input of [{ comment: '' }, { comment: null }, { answers: [], comment: '  ' }, { comment: '\u200b' }]) await refused(input, '変わるところがありません')
    // 回答と一緒なら、回答だけを保存する。画面に出ない文字は、コメントにしない（確認の枠も出ない）
    const { confirm } = await openChat(member).say('× にして', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: poll.options[0].id, value: 'no' }], comment: '\u200b' } }] }, { text: '回答しました' }])
    expect(confirm).toBeUndefined()
    expect(await saved()).toEqual({ comment: null, answers: [{ value: 'no' }] })
    // 前と同じコメントだけ
    await prisma.pollResponse.updateMany({ where: { pollId: poll.id, userId: member.id }, data: { comment: '遅れます' } })
    await refused({ comment: '遅れます' }, '変わるところがありません')
    // 受付が終わったあとは、コメントの確認の枠を出す前に断る
    await prisma.poll.update({ where: { id: poll.id }, data: { status: 'canceled' } })
    await refused({ comment: '行けます' }, '受付を終了しています')
    expect(await saved()).toEqual({ comment: '遅れます', answers: [{ value: 'no' }] })
  })

  it('過ぎた候補・締切で作る頼みは、確認の枠を出さずに断る（確認させてから、保存で断らない）', async () => {
    const admin = await createTestUser('admin')
    const refused = async (name: string, input: Record<string, unknown>, reason: string) => {
      const { seen, confirm } = await openChat(admin).say('作って', [{ tools: [{ name, input }] }, { text: '日付を確かめてください' }])
      expect(confirm).toBeUndefined()
      expect(lastResults(seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining(reason) })
    }
    await refused('create_poll', { ...pollInput('AI過ぎた候補'), options: ['2020-05-01T19:00', '2038-05-02T13:00'] }, '過ぎた日時は入れられません')
    await refused('create_poll', { ...pollInput('AI過ぎた締切'), deadline: '2020-05-01' }, '過ぎた日は選べません')
    await refused('create_song_poll', { title: 'AI過ぎた締切（曲）', deadline: '2020-05-01' }, '過ぎた日は選べません')
    expect(await prisma.poll.count({ where: { title: { startsWith: 'AI過ぎた' } } })).toBe(0)
    expect(await prisma.songPoll.count({ where: { title: { startsWith: 'AI過ぎた' } } })).toBe(0)
  })

  it('直す頼みも、足す過ぎた候補と、過ぎた日へ変える締切は、確認の枠を出さずに断る。前からある過ぎた候補と、変えていない締切は、そのまま直せる', async () => {
    const admin = await createTestUser('admin')
    const [oldOption, comingOption] = ['2020-05-01T19:00', '2038-05-02T13:00']
    const poll = await prisma.poll.create({
      data: { title: 'AI前から過ぎた日程調整', kind: 'activity', userId: admin.id, deadline: new Date('2020-04-20T23:59:00Z'), options: { create: [oldOption, comingOption].map((at) => ({ startsAt: new Date(`${at}:00Z`) })) } },
      select: { id: true },
    })
    const songPoll = await prisma.songPoll.create({ data: { title: 'AI前から過ぎた曲の投票', userId: admin.id, deadline: new Date('2020-04-20T23:59:00Z') }, select: { id: true } })
    const refused = async (name: string, input: Record<string, unknown>, reason: string) => {
      const { seen, confirm } = await openChat(admin).say('直して', [{ tools: [{ name, input }] }, { text: '日付を確かめてください' }])
      expect(confirm).toBeUndefined()
      expect(lastResults(seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining(reason) })
    }
    await refused('update_poll', { id: poll.id, options: [oldOption, comingOption, '2020-06-01T19:00'] }, '過ぎた日時は入れられません')
    await refused('update_poll', { id: poll.id, deadline: '2020-06-01' }, '過ぎた日は選べません')
    await refused('update_song_poll', { id: songPoll.id, deadline: '2020-06-01' }, '過ぎた日は選べません')

    // 過ぎた候補と締切が残っていても、ほかの所は直せる（確認の枠が出て、保存できる）
    const approve = async (tool: { name: string; input: Record<string, unknown> }) => {
      const chat = openChat(admin)
      const { confirm } = await chat.say('直して', [{ tools: [tool] }])
      if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていない')
      await chat.send({ type: 'decision', approved: true, digest: confirm.digest }, [{ text: '直しました' }])
    }
    await approve({ name: 'update_poll', input: { id: poll.id, location: 'スタジオ梅田' } })
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id }, select: { location: true, deadline: true, _count: { select: { options: true } } } })).toEqual({ location: 'スタジオ梅田', deadline: new Date('2020-04-20T23:59:00Z'), _count: { options: 2 } })
    await approve({ name: 'update_song_poll', input: { id: songPoll.id, title: 'AI前から過ぎた曲の投票（直した）' } })
    expect(await prisma.songPoll.findUniqueOrThrow({ where: { id: songPoll.id }, select: { title: true, deadline: true } })).toEqual({ title: 'AI前から過ぎた曲の投票（直した）', deadline: new Date('2020-04-20T23:59:00Z') })
  })

  it('日程調整を直すときは、保存のときも、確認の枠を作ったときと同じ時刻で、過ぎた日を確かめる', async () => {
    const admin = await createTestUser('admin')
    const poll = await prisma.poll.create({ data: { title: 'AI昔の時刻で直す', kind: 'activity', userId: admin.id, options: { create: { startsAt: new Date('2038-05-02T13:00:00Z') } } }, select: { id: true } })
    // 会話の時刻では先の日で、実際の時計では過ぎた日。保存が実際の時計で確かめると、確認させたあとで断ることになる
    const at = new Date('2020-01-01T03:00:00Z')
    const chat = openChat(admin)
    const { confirm } = await chat.say('候補を足して', [{ tools: [{ name: 'update_poll', input: { id: poll.id, options: ['2038-05-02T13:00', '2020-06-01T19:00'] } }] }], [], { at })
    if (confirm?.type !== 'confirm') throw new Error('確認の枠が出ていない')
    await chat.send({ type: 'decision', approved: true, digest: confirm.digest }, [{ text: '足しました' }], { at })
    expect(await prisma.pollOption.count({ where: { pollId: poll.id } })).toBe(2)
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
    for (let i = 0; i < 5; i++) await createPollAsMember(member, { title: `AI上限 ${i}`, kind: 'activity', options: ['2038-05-01T13:00'], description: '', location: '', locationUrl: '', deadline: '' }, now)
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
    const schedule = await openChat(admin).say('予定を入れて', [{ tools: [{ name: 'create_schedule', input: { kind: 'activity', title: 'AI地図', date: '2038-05-01T19:00', location: 'スタジオ', location_url: url } }] }])
    expect(schedule.confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([row]) }] })
  })

  it('日程調整の場所だけを変えると地図も変わる。地図の URL も渡せば、前と同じ URL でも残す', async () => {
    const admin = await createTestUser('admin')
    const map = 'https://maps.example/building'
    const { id } = await prisma.poll.create({ data: { title: 'AI部屋', kind: 'activity', location: 'A室', locationUrl: map, userId: admin.id, options: { create: [{ startsAt: new Date('2038-05-01T13:00:00Z') }] } }, select: { id: true } })
    const update = async (input: object) => {
      const chat = openChat(admin)
      const { confirm } = await chat.say('場所を変えて', [{ tools: [{ name: 'update_poll', input: { id, ...input } }] }])
      await chat.approve(confirm, [{ text: '変えました' }])
      return prisma.poll.findUniqueOrThrow({ where: { id }, select: { location: true, locationUrl: true } })
    }
    expect(await update({ location: 'B室', location_url: map })).toEqual({ location: 'B室', locationUrl: map })
    expect(await update({ title: 'AI部屋2' })).toEqual({ location: 'B室', locationUrl: map })
    expect(await update({ location: 'C室' })).toEqual({ location: 'C室', locationUrl: mapSearchUrl('C室') })
  })

  it('課題曲を並べ替えたり足したりしても、省いた担当と URL は残る。並べなかった曲だけが外れる', async () => {
    const admin = await createTestUser('admin')
    const songs = [
      { title: 'AI曲1', sheetUrl: '', youtubeUrl: 'https://youtu.be/bbbbbb', parts: [{ instrument: 'drums', player: 'AIドラムの人' }] },
      { title: 'AI曲2', sheetUrl: '', youtubeUrl: '', parts: [] },
      { title: 'AI曲3', sheetUrl: '', youtubeUrl: '', parts: [] },
    ]
    const { id } = await prisma.event.create({ data: { title: 'AI曲順のライブ', content: '', date: new Date('2038-05-10T18:00:00Z'), songs: JSON.stringify(songs), userId: admin.id }, select: { id: true } })
    const chat = openChat(admin)
    const reorder = { kind: 'event', id, songs: [{ title: 'AI曲2', parts: [{ instrument: 'bass', player: 'AIベースの人' }] }, { title: 'AI曲1 ' }, { title: 'AI曲4' }] }
    const { confirm } = await chat.say('2を先に、3は外して、4を足して', [{ tools: [{ name: 'update_schedule', input: reorder }] }])
    expect(confirm).toMatchObject({ items: [{ rows: [{ label: '課題曲', value: '外す: AI曲3\n変える: AI曲2 → AI曲2（🎸ベース\u00a0AIベースの人）\n足す: AI曲4\n並び: AI曲2、AI曲1、AI曲4' }] }] })
    await chat.approve(confirm, [{ text: '変えました' }])
    const saved = JSON.parse((await prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } })).songs!)
    expect(saved).toMatchObject([{ title: 'AI曲2', parts: [{ player: 'AIベースの人' }] }, songs[0], { title: 'AI曲4', parts: [] }])
  })

  it('課題曲の担当の楽器は、一覧の値か、楽器の名前で保存する。印で書かれたら、一覧の値に直す', async () => {
    const admin = await createTestUser('admin')
    const old = [{ instrument: 'guitar', player: 'AIギターの人' }, { instrument: 'タンバリン', player: 'AIタンバリンの人' }]
    const songs = [{ title: 'AI楽器の曲', sheetUrl: '', youtubeUrl: '', parts: old }]
    const { id } = await prisma.event.create({ data: { title: 'AI楽器のライブ', content: '', date: new Date('2038-05-10T18:00:00Z'), songs: JSON.stringify(songs), userId: admin.id }, select: { id: true } })
    const change = (instrument: string) => ({ tools: [{ name: 'update_schedule', input: { kind: 'event', id, songs: [{ title: 'AI楽器の曲', parts: [...old, { instrument, player: 'AI足した人' }] }] } }] })
    const chat = openChat(admin)
    // 書き忘れたときと、名前が長すぎるとき。書き忘れを「その他」として保存しない
    for (const [value, reason] of [['', 'instrument を書いてください'], ['あ'.repeat(21), '楽器の名前は20文字以内']]) {
      const wrong = await chat.say('リードを足して', [change(value), { text: '入れられませんでした' }])
      expect(wrong.confirm).toBeUndefined()
      expect(lastResults(wrong.seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining(reason) })
    }
    // 前のライブと同じ担当で登録するときも、以前の値「ギター」と、書いた楽器の名前を使える
    const next = { tools: [{ name: 'create_schedule', input: { kind: 'event', title: 'AI楽器の次のライブ', date: '2048-05-10T18:00', songs: [{ title: 'AI楽器の曲', parts: old }] } }] }
    const copied = await chat.say('同じ担当で次のライブも', [next])
    expect(JSON.stringify(copied.confirm)).toContain('🎸ギター')
    expect(JSON.stringify(copied.confirm)).toContain('🎵タンバリン')
    // 読んだ印をそのまま書いてきても、一覧の値で保存する
    const { confirm } = await chat.say('もう一度', [change('🎸リード')])
    await chat.approve(confirm, [{ text: '足しました' }])
    const saved = JSON.parse((await prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } })).songs!)
    expect(saved[0].parts).toEqual([...old, { instrument: 'lead_guitar', player: 'AI足した人' }])
  })

  it('課題曲の題名を直すと、担当と、報告の動画に付いた曲が残る。無い題名からは直せない', async () => {
    const admin = await createTestUser('admin')
    const songs = [{ title: 'AI誤字の曲', sheetUrl: '', youtubeUrl: 'https://youtu.be/bbbbbb', parts: [{ instrument: 'drums', player: 'AIドラムの人' }] }, { title: 'AIほかの曲', sheetUrl: '', youtubeUrl: '', parts: [] }]
    const { id } = await prisma.event.create({ data: { title: 'AI改名のライブ', content: '', date: new Date('2038-05-10T18:00:00Z'), songs: JSON.stringify(songs), userId: admin.id }, select: { id: true } })
    const videoUrl = 'https://youtu.be/dddddddddd1'
    const post = await prisma.post.create({ data: { title: 'AI改名の報告', content: '', status: 'published', youtubeUrls: [videoUrl], userId: admin.id, eventId: id, songs: { create: { title: 'AI誤字の曲', videoUrl, startSeconds: 5, eventId: id } } }, select: { id: true } })
    const rename = (from: string) => ({ tools: [{ name: 'update_schedule', input: { kind: 'event', id, songs: [{ title: 'AI正しい曲', renamed_from: from }, { title: 'AIほかの曲' }] } }] })
    const chat = openChat(admin)
    const { confirm } = await chat.say('曲名を直して', [rename('AI誤字の曲')])
    const [before, after] = ['AI誤字の曲', 'AI正しい曲'].map((title) => `${title}（🥁\u00a0AIドラムの人）\n動画 https://youtu.be/bbbbbb`)
    expect(confirm).toMatchObject({ items: [{ rows: [{ label: '課題曲', value: `変える前: ${before}\n変えた後: ${after}` }, { label: '動画に付いた曲名', value: 'AI誤字の曲 → AI正しい曲' }] }] })
    await chat.approve(confirm, [{ text: '直しました' }])
    const saved = JSON.parse((await prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } })).songs!)
    expect(saved).toMatchObject([{ ...songs[0], title: 'AI正しい曲' }, songs[1]])
    expect(await prisma.postSong.findMany({ where: { postId: post.id }, select: { title: true } })).toEqual([{ title: 'AI正しい曲' }])
    // 動画に付いた曲と混ざるときは、動画の曲名が残ることを枠に出す
    const swap = { tools: [{ name: 'update_schedule', input: { kind: 'event', id, songs: [{ title: 'AIほかの曲', renamed_from: 'AI正しい曲' }, { title: 'AI正しい曲', renamed_from: 'AIほかの曲' }] } }] }
    const mixed = await openChat(admin).say('題名が逆だった', [swap])
    expect(mixed.confirm).toMatchObject({ items: [{ rows: [{ label: '課題曲' }], warnings: ['動画に付いた「AI正しい曲」の曲名は直りません。報告の「動画の曲を直す」で、外して付け直してください'] }] })
    const { seen } = await openChat(admin).say('もう一度', [rename('AI誤字の曲'), { text: 'ありません' }])
    expect(lastResults(seen)).toMatchObject([{ isError: true, content: expect.stringContaining('課題曲にありません') }])
    // 予定は保存できて、動画の曲名だけ直せなかったら、そのことを伝える
    const back = openChat(admin)
    const again = await back.say('元に戻して', [{ tools: [{ name: 'update_schedule', input: { kind: 'event', id, songs: [{ title: 'AI戻した曲', renamed_from: 'AI正しい曲' }, { title: 'AIほかの曲' }] } }] }])
    const transaction = prisma.$transaction.bind(prisma) as (work: unknown) => Promise<unknown>
    const failing = jest.spyOn(prisma, '$transaction').mockImplementation(((work: unknown) => (Array.isArray(work) ? Promise.reject(new Error('つながらない')) : transaction(work))) as never)
    const { done } = await back.approve(again.confirm, [{ text: '直しました' }])
    failing.mockRestore()
    expect(done).toEqual(['予定「AI改名のライブ」を変更しました（動画に付いた曲名は直せませんでした）'])
    const nameless = await openChat(admin).say('題名は？', [{ tools: [{ name: 'update_schedule', input: { kind: 'event', id, songs: [{ renamed_from: 'AI戻した曲' }] } }] }, { text: '題名は？' }])
    expect(lastResults(nameless.seen)).toMatchObject([{ isError: true, content: expect.stringContaining('新しい題名') }])
  })

  it('課題曲の URL と担当は、null や空なら消える。同じ題名が2つあって省かれたとき・形が違うときは、断る', async () => {
    const admin = await createTestUser('admin')
    const twice = ['AI前半の人', 'AI後半の人'].map((player) => ({ title: 'AI同じ曲', sheetUrl: '', youtubeUrl: '', parts: [{ instrument: 'drums', player }] }))
    const songs = [{ title: 'AI一度の曲', sheetUrl: '', youtubeUrl: 'https://youtu.be/bbbbbb', parts: [{ instrument: 'drums', player: 'AIドラムの人' }] }, ...twice]
    const { id } = await prisma.event.create({ data: { title: 'AI二度やるライブ', content: '', date: new Date('2038-05-10T18:00:00Z'), songs: JSON.stringify(songs), userId: admin.id }, select: { id: true } })
    const change = (next: unknown) => ({ tools: [{ name: 'update_schedule', input: { kind: 'event', id, songs: next } }] })
    const cleared = await openChat(admin).say('動画と担当を消して', [change([{ title: 'AI一度の曲', youtube_url: null, parts: [] }])])
    expect(cleared.confirm).toMatchObject({ items: [{ rows: [{ label: '前の課題曲' }, { label: '新しい課題曲', value: 'AI一度の曲' }] }] })
    const refused: [unknown, string][] = [
      [[{ title: 'AI同じ曲' }], 'どちらか分かりません'],
      [[{ title: 'AI同じ曲', sheet_url: '', youtube_url: 'https://youtu.be/cccccc' }], 'どちらか分かりません'],
      // いまは1曲だけの題名を、もう1曲足すとき。省いたほうに、前の曲の担当を付けない
      [[{ title: 'AI一度の曲' }, { title: 'AI一度の曲', youtube_url: 'https://youtu.be/cccccc' }], 'どちらか分かりません'],
      [['AI一度の曲'], '一覧で指定'],
      ['AI一度の曲', '一覧で指定'],
      [null, '一覧で指定'],
      [[{ title: 'AI一度の曲', parts: ['ドラム: AIドラムの人'] }], '一覧で指定'],
    ]
    for (const [next, message] of refused) {
      const { confirm, seen } = await openChat(admin).say('曲を変えて', [change(next), { text: 'できませんでした' }])
      expect(confirm).toBeUndefined()
      expect(lastResults(seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining(message) })
    }
  })

  it('まだ答えていない人は、終わった予定では出さない', async () => {
    const [admin, member] = [await createTestUser('admin'), await createTestUser('member')]
    const at = (date: string) => prisma.activitySchedule.create({ data: { title: 'AI未回答の練習', content: '', date: new Date(date), userId: admin.id }, select: { id: true } })
    const [next, past] = [await at('2038-05-10T18:00:00Z'), await at('2020-05-10T18:00:00Z')]
    const { seen } = await openChat(member).say('答えてない人は？', [{ tools: [next, past].map(({ id }) => ({ name: 'get_schedule', input: { kind: 'activity', id } })) }, { text: '答えます' }])
    const [upcoming, finished] = lastResults(seen).map(({ content }) => JSON.parse(content))
    expect(upcoming.not_answered).toContain(member.name)
    expect(finished.not_answered).toBeNull()
  })

  it('任意の項目が無くても進められ、無いことが枠に出る。必須の日時が無ければ、枠を出さずに断る', async () => {
    const admin = await createTestUser('admin')
    const none = (label: string) => ({ label, value: '（なし）' })
    const create = (kind: string, date?: string) => ({ tools: [{ name: 'create_schedule', input: { kind, title: 'AI任意なし', ...(date ? { date } : {}) } }] })
    const event = await openChat(admin).say('ライブを入れて', [create('event', '2038-05-01T19:00')])
    expect(event.confirm).toMatchObject({ items: [{ rows: [{ label: '種類' }, { label: '題名' }, { label: '日時' }, none('場所'), none('課題曲')] }] })
    // 練習には課題曲の欄が無いので、出さない
    const activity = await openChat(admin).say('練習を入れて', [create('activity', '2038-05-01T19:00')])
    expect(activity.confirm).toMatchObject({ items: [{ rows: [{ label: '種類' }, { label: '題名' }, { label: '日時' }, none('場所')] }] })
    const poll = await openChat(admin).say('日程調整を作って', [{ tools: [{ name: 'create_poll', input: { ...pollInput('AI任意なし'), location: undefined } }] }])
    expect(poll.confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([none('締切'), none('場所')]) }] })

    // お知らせメールが届くのは、これからの予定だけ
    expect(activity.confirm).toMatchObject({ items: [{ warnings: ['メンバー全員にお知らせメールが届きます'] }] })
    const past = await openChat(admin).say('先月の練習を登録して', [create('activity', '2020-05-01T19:00')])
    expect(past.confirm).toMatchObject({ items: [{ warnings: ['過ぎた日付です'] }] })
    // 日の変わり目: きのうの終わりは「過ぎた日付」、きょうの 0:00 は「もう始まった予定」
    const yesterday = await openChat(admin).say('きのうの練習を登録して', [create('activity', '2038-03-31T23:59')])
    expect(yesterday.confirm).toMatchObject({ items: [{ warnings: ['過ぎた日付です'] }] })
    // きょうの、もう始まった予定（ちょうども）は、メールが届かない。届くと言わない。1分あとなら届く
    for (const time of ['2038-04-01T00:00', '2038-04-01T09:00', '2038-04-01T12:00']) {
      const started = await openChat(admin).say('きょうの練習を登録して', [create('activity', time)])
      expect(started.confirm).toMatchObject({ items: [{ warnings: ['もう始まった予定なので、お知らせメールは届きません'] }] })
    }
    const soon = await openChat(admin).say('きょうの練習を登録して', [create('activity', '2038-04-01T12:01')])
    expect(soon.confirm).toMatchObject({ items: [{ warnings: ['メンバー全員にお知らせメールが届きます'] }] })

    const undated = await openChat(admin).say('練習を入れて', [create('activity'), { text: '日時をください' }])
    expect(undated.confirm).toBeUndefined()
    expect(lastResults(undated.seen)[0]).toMatchObject({ isError: true })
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
    ['長すぎる楽器の名前', 'update_my_profile', { instruments: ['あ'.repeat(21)] }, '楽器の名前は20文字以内'],
    ['長すぎる名前', 'update_my_profile', { name: 'あ'.repeat(41) }, '40文字以内'],
    ['時刻の無い候補', 'create_poll', { title: 'AI時刻なし', kind: 'activity', options: ['2038-05-01'] }, '時刻まで指定してください'],
    ['「いいね」の型違い', 'like_post', { id: 'x', liked: 'true' }, ''],
    ['実在しない日付での検索', 'list_schedules', { to: '2038-02-29' }, '実在する日付'],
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
      data: { title: 'AI通しの練習', kind: 'activity', location: 'スタジオ梅田', userId: admin.id, options: { create: [{ startsAt: new Date('2038-03-20T13:00:00Z') }, { startsAt: new Date('2038-03-21T13:00:00Z') }] } },
      select: { id: true, options: { select: { id: true }, orderBy: { startsAt: 'asc' } } },
    })
    const [first, second] = poll.options
    const memberChat = openChat(member)
    await memberChat.say('1つ目は参加、2つ目は無理', [
      { tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: first.id, value: 'yes' }, { option_id: second.id, value: 'no' }], comment: '20時から' } }] },
    ]).then(async ({ confirm }) => {
      // コメントは全員に見えるので、書く前に見せる
      expect(confirm).toMatchObject({ items: [{ rows: [{ label: '回答' }, { label: 'コメント', value: '20時から' }], warnings: ['コメントは、メンバー全員と、回答用の URL を知っている人に見えます'] }] })
      expect(await prisma.pollResponse.count({ where: { pollId: poll.id } })).toBe(0)
      await memberChat.approve(confirm, [{ text: '答えました' }])
    })
    // 1つだけ変えても、ほかの候補の回答とコメントは残る
    await memberChat.say('2つ目は△にして', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: second.id, value: 'maybe' }] } }] }, { text: '変えました' }])
    const response = await prisma.pollResponse.findFirstOrThrow({ where: { pollId: poll.id, userId: member.id }, include: { answers: true } })
    expect(response.comment).toBe('20時から')
    expect(new Map(response.answers.map((a) => [a.optionId, a.value]))).toEqual(new Map([[first.id, 'yes'], [second.id, 'maybe']]))
    // コメントだけを直すときは、answers を省ける（null でも同じ）。回答は前のまま残り、結果に、保存したコメントが返る
    const note = await memberChat.say('コメントを「21時から」にして', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: null, comment: '21時から' } }] }])
    expect(note.confirm).toMatchObject({ items: [{ rows: [{ label: '回答' }, { label: 'コメント', value: '20時から → 21時から' }] }] })
    const noted = await memberChat.approve(note.confirm, [{ text: '直しました' }])
    expect(JSON.parse(lastResults(noted.seen)[0].content)).toEqual({ ok: true, answers: [expect.stringContaining('○'), expect.stringContaining('△')], comment: '21時から' })
    const renoted = await prisma.pollResponse.findFirstOrThrow({ where: { pollId: poll.id, userId: member.id }, include: { answers: true } })
    expect(renoted.comment).toBe('21時から')
    expect(new Map(renoted.answers.map((a) => [a.optionId, a.value]))).toEqual(new Map([[first.id, 'yes'], [second.id, 'maybe']]))
    // まだ答えていない人は、コメントだけでは入れられない。何も書かなければ、断る
    const blank = async (input: Record<string, unknown>) => lastResults((await openChat(admin).say('コメントだけ', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, ...input } }] }, { text: 'できませんでした' }])).seen)[0]
    expect(await blank({ comment: '行けたら行く' })).toEqual({ content: '1つ以上の候補に回答してください', isError: true })
    expect(await blank({})).toEqual({ content: 'answers か comment を指定してください', isError: true })

    const chat = openChat(admin)
    // スタジオの予約がこれからか済みかは、推測で決めずに、聞いてもらう（練習の前の日に決める）
    const at = new Date('2038-03-19T03:00:00Z')
    const unasked = await chat.say('1つ目に決めて', [{ tools: [{ name: 'decide_poll', input: { id: poll.id, option_id: first.id } }] }, { text: 'スタジオの予約は？' }], [], { at })
    expect(unasked.confirm).toBeUndefined()
    expect(lastResults(unasked.seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining('利用者に聞いてから、studio_booking を付けて') })
    const decide = await chat.say('これから', [{ tools: [{ name: 'decide_poll', input: { id: poll.id, option_id: first.id, studio_booking: 'todo' } }] }], [], { at })
    expect(decide.confirm).toMatchObject({
      items: [{ rows: expect.arrayContaining([{ label: '回答', value: '参加 1名、未定 0名、不参加 0名' }, { label: 'スタジオの予約', value: 'これから' }]) }],
    })
    const decided = await chat.send({ type: 'decision', approved: true, digest: decide.confirm!.type === 'confirm' ? decide.confirm!.digest : '' }, [{ text: '決めました' }], { at })
    const schedule = JSON.parse(lastResults(decided.seen)[0].content) as { id: string; booking_task: boolean }
    expect(schedule.booking_task).toBe(true)
    expect(await prisma.scheduleTask.findMany({ where: { activityScheduleId: schedule.id }, select: { title: true, userId: true } })).toEqual([{ title: 'スタジオの予約', userId: admin.id }])

    // 下書きは確認なしで作れる。出欠から参加者が入る
    const draft = await chat.say('この練習の報告を下書きして', [{ tools: [{ name: 'create_report', input: { schedule_kind: 'activity', schedule_id: schedule.id } }] }, { text: '作りました' }])
    expect(draft.confirm).toBeUndefined()
    const { id: postId } = JSON.parse(lastResults(draft.seen)[0].content) as { id: string }
    const saved = await prisma.post.findUniqueOrThrow({ where: { id: postId }, include: { participants: true } })
    expect(saved).toMatchObject({ status: 'draft', activityScheduleId: schedule.id })
    // 公開か下書きか・付いた題名・写真と動画の数を、結果で返す（AI が、渡した内容から推測で伝えなくて済むように）
    expect(JSON.parse(lastResults(draft.seen)[0].content)).toEqual({ ok: true, id: postId, path: `/posts/${postId}`, edit_path: `/posts/${postId}/edit`, status: '下書き', title: saved.title, photos: 0, videos: 0 })
    expect(saved.participants.map((p) => p.userId)).toEqual([member.id])

    // 公開は確認が要る
    const read = await chat.say('見せて', [{ tools: [{ name: 'get_post', input: { id: postId } }] }, { text: 'こちらです' }])
    const { version } = JSON.parse(lastResults(read.seen)[0].content) as { version: string }
    const youtube = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    const publish = await chat.say('この動画を付けて公開して', [{ tools: [{ name: 'update_post', input: { id: postId, version, add_youtube_urls: [youtube], publish: true } }] }])
    // 同時に変えたものも、すべて枠に出る
    expect(publish.confirm).toMatchObject({ items: [{ title: '活動報告を公開する', rows: expect.arrayContaining([{ label: '参加メンバー', value: 'AI進行のメンバー', names: true }, { label: 'YouTube', value: youtube }]) }] })
    const published = await chat.send({ type: 'decision', approved: true, digest: publish.confirm!.type === 'confirm' ? publish.confirm!.digest : '' }, [{ text: '公開しました' }])
    expect((await prisma.post.findUniqueOrThrow({ where: { id: postId } })).status).toBe('published')
    // 結果の version は、保存したあとの値。続けて変えるときに、調べ直さずに使える
    const result = JSON.parse(lastResults(published.seen)[0].content) as { version: string }
    expect(result).toEqual({ ok: true, path: `/posts/${postId}`, status: '公開済み', title: saved.title, photos: 0, videos: 1, version: expect.any(String) })
    expect(result.version).not.toBe(version)
    const again = await chat.say('題名を直して', [{ tools: [{ name: 'update_post', input: { id: postId, version: result.version, title: 'AI通しの練習の報告' } }] }])
    expect(again.confirm).toMatchObject({ items: [{ title: expect.stringContaining('を変更する') }] })
    expect(chat.deferred).toEqual(['poll.notifyDecided', 'post.syncVideos', 'post.syncVideos', 'post.notify'])
  })
})

describe('予定の、活動報告の状態', () => {
  const read = async (actor: Actor, name: string, input: Record<string, unknown> = {}) => JSON.parse(lastResults((await openChat(actor).say('調べて', [{ tools: [{ name, input }] }, { text: 'これです' }])).seen)[0].content)
  const ids = (items: { id: string }[]) => items.map((item) => item.id)
  const find = (items: { id: string }[], { id }: { id: string }) => items.find((item) => item.id === id)

  it('下書きのある予定は「まだ書いていない」に入れず、下書きに、もとの予定を付ける。下書きは、メンバーには知らせない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const drafted = await createActivity(admin, 'AI下書きのある練習', '2038-03-30T19:00:00Z')
    const blank = await createActivity(admin, 'AI報告の無い練習', '2038-03-29T19:00:00Z')
    const draft = (title: string, activityScheduleId?: string) => prisma.post.create({ data: { title, content: '', youtubeUrls: [], videoUrls: [], images: [], status: 'draft', userId: admin.id, activityScheduleId }, select: { id: true } })
    const post = await draft('AI書きかけの報告', drafted.id)
    const alone = await draft('AI予定の無い下書き')

    const overview = await read(admin, 'get_overview')
    expect(ids(overview.reports_to_write)).toContain(blank.id)
    expect(ids(overview.reports_to_write)).not.toContain(drafted.id)
    expect(overview.report_drafts).toContainEqual({
      id: post.id,
      title: 'AI書きかけの報告',
      edit_path: `/posts/${post.id}/edit`,
      schedule: { kind: 'activity', id: drafted.id, path: `/activity-schedules/${drafted.id}`, title: 'AI下書きのある練習', date: '2038年3月30日(火) 19:00' },
    })
    expect(overview.report_drafts).toContainEqual({ id: alone.id, title: 'AI予定の無い下書き', edit_path: `/posts/${alone.id}/edit`, schedule: null })

    const range = { period: 'past', from: '2038-03-29', to: '2038-03-30' }
    const forAdmin = (await read(admin, 'list_schedules', range)).schedules
    expect(find(forAdmin, drafted)).toMatchObject({ report: '下書きがある', report_draft: { id: post.id, edit_path: `/posts/${post.id}/edit` } })
    expect(find(forAdmin, blank)).toMatchObject({ report: 'まだ書かれていない' })
    expect(find(forAdmin, blank)).not.toHaveProperty('report_draft')
    const forMember = find((await read(member, 'list_schedules', range)).schedules, drafted)
    expect(forMember).toMatchObject({ report: 'まだ書かれていない' })
    expect(forMember).not.toHaveProperty('report_draft')
    expect(JSON.stringify(await read(member, 'get_schedule', { kind: 'activity', id: drafted.id }))).not.toContain(post.id)

    // 同じ予定に下書きが2つあっても、どちらにも、もとの予定が付く
    const second = await draft('AI書きかけの報告（2つ目）', drafted.id)
    const schedules = async () => new Map<string, unknown>((await read(admin, 'get_overview')).report_drafts.map((item: { id: string; schedule: unknown }) => [item.id, item.schedule]))
    const both = await schedules()
    expect([both.get(post.id), both.get(second.id)]).toEqual([expect.objectContaining({ id: drafted.id, title: 'AI下書きのある練習' }), expect.objectContaining({ id: drafted.id, title: 'AI下書きのある練習' })])
    // もとの練習が削除されたら、もとの予定なしにする（練習は、消しても報告に ID が残る。開けないページを案内させない）
    await prisma.activitySchedule.delete({ where: { id: drafted.id } })
    const gone = await schedules()
    expect([gone.get(post.id), gone.get(second.id)]).toEqual([null, null])
  })

  it('きょう始まった予定は、past を調べたときも別に返し、どこまで進んだかを付ける', async () => {
    const admin = await createTestUser('admin')
    // now は、日本時間の 4月1日 12:00
    const started = await createActivity(admin, 'AIきょう始まった練習', '2038-04-01T10:00:00Z')
    const later = await createActivity(admin, 'AIきょうこれからの練習', '2038-04-01T19:00:00Z')
    const progress = 'きょう、もう始まった（終わりの時刻は無い）'

    const past = await read(admin, 'list_schedules', { period: 'past', from: '2038-03-31' })
    expect(ids(past.schedules)).not.toContain(started.id)
    expect(find(past.started_today, started)).toMatchObject({ progress, report: 'まだ書かれていない' })
    expect(ids(past.started_today)).not.toContain(later.id)

    const today = await read(admin, 'list_schedules', { from: '2038-04-01', to: '2038-04-01' })
    expect(find(today.schedules, started)).toMatchObject({ progress })
    expect(find(today.schedules, later)).not.toHaveProperty('progress')
    expect(today).not.toHaveProperty('started_today')
    expect(ids((await read(admin, 'get_overview')).reports_to_write)).toContain(started.id)
  })
})

it('課題曲の担当に、頼んだ人を入れる。演奏した曲を調べる', async () => {
  const member = await createTestUser('member')
  const songs = (title: string) => JSON.stringify([{ title, sheetUrl: '', youtubeUrl: '', parts: [{ instrument: 'vocal', player: 'AIの歌う人' }] }])
  const event = (title: string, date: string, song: string) => prisma.event.create({ data: { title, content: '', date: new Date(date), songs: songs(song), userId: member.id }, select: { id: true } })
  const { id } = await event('AI次のライブ', '2099-05-10T18:00:00Z', 'AI次の曲')
  await event('AI前のライブ', '2020-05-10T18:00:00Z', 'AI前の曲')

  const chat = openChat(member)
  const joined = await chat.say('次のライブ、ベースで入る', [{ tools: [{ name: 'join_event_song', input: { id, title: 'AI次の曲', instrument: 'bass' } }] }, { text: '入れました' }])
  expect(joined.confirm).toBeUndefined()
  expect(joined.done).toEqual(['「AI次の曲」（AI次のライブ）のベースの担当に入りました'])
  expect((await prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } })).songs).toContain(JSON.stringify({ instrument: 'bass', player: member.name }))
  const { seen } = await chat.say('歌う人が前に何を歌ったか', [{ tools: [{ name: 'list_played_songs', input: { query: 'AIの歌う人' } }] }, { text: '「AI前の曲」です' }])
  expect(JSON.parse(lastResults(seen)[0].content)).toMatchObject({ total: 1, songs: [{ title: 'AI前の曲', played: [{ event: 'AI前のライブ', parts: ['🎤\u00a0AIの歌う人'] }] }] })

  // 楽器は、保存してある値（vocal）と名前（以前のデータ）を混ぜずに、いつも名前で渡す。変更の道具は、名前で書かれても一覧の値に直す
  const now = await chat.say('次のライブの担当は？', [{ tools: [{ name: 'get_schedule', input: { kind: 'event', id } }] }, { text: '🎤 AIの歌う人' }])
  expect(JSON.parse(lastResults(now.seen)[0].content)).toMatchObject({ songs: [{ parts: [{ instrument: 'ボーカル', mark: '🎤', player: 'AIの歌う人' }, { instrument: 'ベース', mark: '🎸ベース', player: member.name }] }] })

  // 楽器を言い直されても前の担当は残るので、いま入っている全部を返す
  const again = await chat.say('ギターだった', [{ tools: [{ name: 'join_event_song', input: { id, title: 'AI次の曲', instrument: 'lead_guitar' } }] }, { text: 'ベースは画面で外してください' }])
  expect(JSON.parse(lastResults(again.seen)[0].content)).toEqual({ ok: true, my_parts: ['🎸ベース', '🎸リード'] })

  // 一覧に無い楽器は、名前のまま入れる。読んだ印をそのまま書いてきたら、一覧の値に直す（同じ担当に2回入れない）
  const own = await chat.say('タンバリンも', [{ tools: [{ name: 'join_event_song', input: { id, title: 'AI次の曲', instrument: 'タンバリン' } }] }, { text: '入れました' }])
  expect(own.done).toEqual(['「AI次の曲」（AI次のライブ）のタンバリンの担当に入りました'])
  expect(JSON.parse(lastResults(own.seen)[0].content)).toEqual({ ok: true, my_parts: ['🎸ベース', '🎸リード', '🎵タンバリン'] })
  expect((await prisma.event.findUniqueOrThrow({ where: { id }, select: { songs: true } })).songs).toContain(JSON.stringify({ instrument: 'タンバリン', player: member.name }))
  const twice = await chat.say('ベースで入れて', [{ tools: [{ name: 'join_event_song', input: { id, title: 'AI次の曲', instrument: '🎸ベース' } }] }, { text: 'もう入っています' }])
  expect(lastResults(twice.seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining('もう担当に入っています') })

  // 同じ題名の曲が2つあるときは、どちらかを決めつけない
  await prisma.event.update({ where: { id }, data: { songs: JSON.stringify([1, 2].map(() => ({ title: 'AI同じ曲', sheetUrl: '', youtubeUrl: '', parts: [] }))) } })
  const unsure = await chat.say('同じ曲のドラムも', [{ tools: [{ name: 'join_event_song', input: { id, title: 'AI同じ曲', instrument: 'drums' } }] }, { text: 'どちらの曲ですか' }])
  expect(lastResults(unsure.seen)[0].content).toContain('同じ題名の課題曲が2つあり')
})

it('プロフィールの楽器に、一覧に無い楽器の名前を足せる', async () => {
  const member = await createTestUser('member')
  await prisma.user.update({ where: { id: member.id }, data: { instruments: JSON.stringify(['ベース', 'その他']) } })
  const chat = openChat(member)
  // 読んだ印をそのまま書いてきても、名前に戻す。名前を書いたら、「その他」は残さない
  const { confirm } = await chat.say('タンバリンとカズーもできる', [{ tools: [{ name: 'update_my_profile', input: { instruments: ['🎸ベース', 'その他', 'タンバリン', '🎵カズー'] } }] }])
  expect(JSON.stringify(confirm)).toContain('🎵タンバリン')
  await chat.approve(confirm, [{ text: '足しました' }])
  expect(JSON.parse((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).instruments!)).toEqual(['ベース', 'タンバリン', 'カズー'])
})

it('名前を変えたあと、続けて担当に入ると、新しい名前で入る', async () => {
  const member = await createTestUser('member')
  const event = await prisma.event.create({ data: { title: 'AI改名のライブ', content: '', date: new Date('2099-05-10T18:00:00Z'), songs: JSON.stringify([{ title: 'AI改名の曲', sheetUrl: '', youtubeUrl: '', parts: [] }]), userId: member.id } })
  const chat = openChat(member)
  const name = `${member.name} 葵`
  const { confirm } = await chat.say('名前を変えて、次のライブのベースにも入れて', [{ tools: [{ name: 'update_my_profile', input: { name } }] }])
  await chat.approve(confirm, [{ tools: [{ name: 'join_event_song', input: { id: event.id, title: 'AI改名の曲', instrument: 'bass' } }] }, { text: '入れました' }])
  expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).songs).toContain(JSON.stringify({ instrument: 'bass', player: name }))
})

describe('集金', () => {
  const entries = async (title: string) => (await prisma.feeSheet.findFirstOrThrow({ where: { title }, include: { entries: { orderBy: { createdAt: 'asc' } } } })).entries

  it('作る前に、人ごとの金額を見せる → 受け取った人に印を付ける。残りを答える', async () => {
    const [admin, member] = [await createTestUser('admin'), await createTestUser('member')]
    const chat = openChat(admin)
    const input = { title: 'AIのスタジオ代', direction: 'collect', amount: 5000, amount_is_total: true, members: [{ name: member.name }, { name: admin.name }], guests: [{ name: 'AIの登録なし', amount: 1000 }], deadline: '2099-01-31' }
    const asked = await chat.say('5000円を割って集めたい', [{ tools: [{ name: 'create_fee_sheet', input }] }])
    expect(asked.confirm).toMatchObject({
      items: [
        {
          rows: expect.arrayContaining([
            { label: '種類', value: 'メンバーから集める' },
            { label: '人と金額', value: `${member.name} 2,000円\n${admin.name} 2,000円\nAIの登録なし（登録なし） 1,000円` },
            { label: '合計', value: '5,000円' },
          ]),
          warnings: ['表に入れたメンバーにお知らせメールが届きます'],
        },
      ],
    })
    expect(await prisma.feeSheet.count({ where: { title: 'AIのスタジオ代' } })).toBe(0)
    const created = await chat.approve(asked.confirm, [{ text: '作りました' }])
    // 割り算の結果を、AI がもう一度調べずに答えられる
    expect(JSON.parse(lastResults(created.seen)[0].content)).toMatchObject({ entries: [`${member.name} 2,000円`, `${admin.name} 2,000円`, 'AIの登録なし 1,000円'], total: '5,000円' })
    expect(chat.deferred).toEqual(['fee.notifyCreated'])
    expect((await entries('AIのスタジオ代')).map((entry) => [entry.name, entry.amount])).toEqual([[member.name, 2000], [admin.name, 2000], ['AIの登録なし', 1000]])

    const { id } = await prisma.feeSheet.findFirstOrThrow({ where: { title: 'AIのスタジオ代' } })
    const settle = await chat.say('登録なしの人から受け取った', [{ tools: [{ name: 'settle_fee', input: { id, names: ['AIの登録なし'] } }] }])
    expect(settle.confirm).toMatchObject({ items: [{ rows: [{ label: '人と金額', value: 'AIの登録なし 1,000円' }] }] })
    const settled = await chat.approve(settle.confirm, [{ text: '付けました' }])
    expect(JSON.parse(lastResults(settled.seen)[0].content)).toMatchObject({ not_settled: [`${member.name} 2,000円`, `${admin.name} 2,000円`] })
    const listed = await chat.say('だれがまだ？', [{ tools: [{ name: 'list_fee_sheets', input: { only_open: true } }] }, { text: '2人です' }])
    expect(lastResults(listed.seen)[0].content).toContain(JSON.stringify([`${member.name} 2,000円`, `${admin.name} 2,000円`]))
    expect((await entries('AIのスタジオ代')).map((entry) => [entry.name, entry.settledById])).toEqual([[member.name, null], [admin.name, null], ['AIの登録なし', admin.id]])

    // 払う本人は、自分の分に印を付けられない
    const forMember = openChat(member)
    const refused = await forMember.say('払ったから付けて', [{ tools: [{ name: 'settle_fee', input: { id, names: [member.name] } }] }, { text: '管理者が付けます' }])
    expect(refused.confirm).toBeUndefined()
    expect(lastResults(refused.seen)[0]).toEqual({ content: '集めるお金の印は、受け取った管理者だけが付けられます', isError: true })
    const { seen } = await forMember.say('いくら払えばいい？', [{ tools: [{ name: 'get_overview', input: {} }] }, { text: '2,000円です' }])
    expect(JSON.parse(lastResults(seen)[0].content)).toMatchObject({ fees_to_pay: [{ title: 'AIのスタジオ代', mine: '未払い 2,000円', rest: '2名・4,000円' }] })
  })
})

describe('曲の投票', () => {
  const song = async (title: string) => prisma.songCandidate.findFirstOrThrow({ where: { title }, include: { votes: true, parts: true } })

  it('作る → メンバーが候補を出して投票し、担当に入る → 決めると、ライブの課題曲に入る', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const event = await prisma.event.create({ data: { title: 'AI春のライブ', content: '', date: new Date('2038-05-10T18:00:00Z'), userId: admin.id }, select: { id: true } })

    const forAdmin = openChat(admin)
    const asked = await forAdmin.say('春のライブの曲を投票で決めたい', [{ tools: [{ name: 'create_song_poll', input: { title: 'AI春の曲', event_id: event.id, deadline: '2038-04-20' } }] }])
    expect(asked.confirm).toMatchObject({
      items: [{ rows: [{ label: '題名', value: 'AI春の曲' }, { label: 'ライブ', value: expect.stringContaining('AI春のライブ') }, { label: '締切', value: expect.stringContaining('4月20日') }], warnings: ['メンバー全員にお知らせメールが届きます'] }],
    })
    expect(await prisma.songPoll.count({ where: { title: 'AI春の曲' } })).toBe(0)
    await forAdmin.approve(asked.confirm, [{ text: '作りました' }])
    const { id } = await prisma.songPoll.findFirstOrThrow({ where: { title: 'AI春の曲' }, select: { id: true } })
    expect(forAdmin.deferred).toEqual(['song.notifyCreated'])

    const forMember = openChat(member)
    const songs = [{ title: 'AI曲A', artist: 'バンドA', video_url: 'https://youtu.be/aaaaaa', length: '4:30' }, { title: 'AI曲B' }]
    const added = await forMember.say('この2曲を候補に', [{ tools: [{ name: 'add_song_candidates', input: { id, songs } }] }])
    expect(added.confirm).toMatchObject({ items: [{ rows: [{ label: '1曲目', value: 'AI曲A（バンドA）\nhttps://youtu.be/aaaaaa\n4:30' }, { label: '2曲目', value: 'AI曲B' }] }] })
    await forMember.approve(added.confirm, [{ text: '出しました' }])
    // もう出ている曲は、何をとばしたかを返す
    const more = await forMember.say('この2曲も', [{ tools: [{ name: 'add_song_candidates', input: { id, songs: [{ title: 'AI曲B' }, { title: 'AI曲C' }] } }] }])
    const skipped = await forMember.approve(more.confirm, [{ text: '1曲はもう出ていました' }])
    const [a, b, c] = [await song('AI曲A'), await song('AI曲B'), await song('AI曲C')]
    // 続けて投票できるように、頼まれた曲の候補の番号も返す（とばした曲も含めて）
    expect(JSON.parse(lastResults(skipped.seen)[0].content)).toMatchObject({ added: 1, already_there: ['AI曲B'], candidates: [{ candidate_id: b.id, song: 'AI曲B' }, { candidate_id: c.id, song: 'AI曲C' }] })

    // 投票と、自分の担当は、自分だけのことなので確認を挟まない
    const voted = await forMember.say('Aに◎、Bに△。Aはベースで入る', [
      { tools: [{ name: 'vote_songs', input: { id, votes: [{ candidate_id: a.id, value: 'best' }, { candidate_id: b.id, value: 'fair' }] } }, { name: 'join_song_part', input: { id, candidate_id: a.id, instrument: 'bass' } }] },
      { text: '入れました' },
    ])
    expect(voted.confirm).toBeUndefined()
    expect(voted.done).toEqual(['「AI春の曲」に投票しました（◎ AI曲A、△ AI曲B）', '「AI曲A」のベースの担当に入りました'])
    expect(lastResults(voted.seen).map((result) => JSON.parse(result.content)).at(-1)).toEqual({ ok: true, my_parts: ['🎸ベース'] })
    expect((await song('AI曲A')).votes).toMatchObject([{ userId: member.id, value: 'best' }])
    expect((await song('AI曲A')).parts).toMatchObject([{ instrument: 'bass', player: member.name }])

    const decided = await forAdmin.say('1位に決めて', [{ tools: [{ name: 'decide_songs', input: { id, candidate_ids: [a.id] } }] }])
    expect(decided.confirm).toMatchObject({ items: [{ rows: [{ label: '曲', value: 'AI曲A（バンドA）　3点・4:30' }, { label: '投票', value: expect.stringMatching(/^済み 1名、まだ \d+名$/) }, { label: '課題曲に入れるライブ', value: expect.stringContaining('AI春のライブ') }, { label: '担当', value: expect.stringContaining('AI曲A: 🎸ベース\u00a0') }] }] })
    await forAdmin.approve(decided.confirm, [{ text: '決めました' }])
    const { songs: saved } = await prisma.event.findUniqueOrThrow({ where: { id: event.id }, select: { songs: true } })
    expect(JSON.stringify(saved)).toContain('AI曲A')
    expect(JSON.stringify(saved)).not.toContain('AI曲B')
  })

  it('曲名を並べて頼まれたら、投票と候補を1回の確認で作る。重なった曲は1つにする', async () => {
    const admin = await createTestUser('admin')
    const chat = openChat(admin)
    const asked = await chat.say('A と B で曲の投票を作って', [{ tools: [{ name: 'create_song_poll', input: { title: 'AI候補つき', songs: [{ title: 'AI初A', artist: 'バンドA' }, { title: 'AI初B' }, { title: 'AI初B' }] } }] }])
    expect(asked.confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([{ label: '1曲目', value: 'AI初A（バンドA）' }, { label: '2曲目', value: 'AI初B' }]), warnings: expect.arrayContaining(['同じ曲が重なっていた1曲は、とばします']) }] })
    await chat.approve(asked.confirm, [{ text: '作りました' }])
    const { candidates } = await prisma.songPoll.findFirstOrThrow({ where: { title: 'AI候補つき' }, select: { candidates: { orderBy: { createdAt: 'asc' }, select: { title: true, userId: true } } } })
    expect(candidates).toEqual([{ title: 'AI初A', userId: admin.id }, { title: 'AI初B', userId: admin.id }])
  })

  it('持ち票を超える投票・もう出ている曲・ほかの投票の候補は、理由を返して断る。何も変えない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const candidates = { create: ['AI票A', 'AI票B', 'AI票C'].map((title) => ({ title })) }
    const poll = await prisma.songPoll.create({ data: { title: 'AI断る曲', userId: admin.id, candidates }, include: { candidates: true } })
    const elsewhere = await prisma.songPoll.create({ data: { title: 'AI別の曲', userId: admin.id, candidates: { create: [{ title: 'AI別' }] } }, include: { candidates: true } })
    const refuse = async (name: string, input: Record<string, unknown>) => {
      const { seen, confirm } = await openChat(member).say('お願い', [{ tools: [{ name, input: { id: poll.id, ...input } }] }, { text: 'できませんでした' }])
      expect(confirm).toBeUndefined()
      const [result] = lastResults(seen)
      expect(result.isError).toBe(true)
      return result.content
    }
    expect(await refuse('vote_songs', { votes: poll.candidates.map(({ id }) => ({ candidate_id: id, value: 'best' })) })).toContain('◎')
    expect(await refuse('vote_songs', { votes: [{ candidate_id: elsewhere.candidates[0].id, value: 'best' }] })).toContain('候補の指定が正しくありません')
    expect(await refuse('add_song_candidates', { songs: [{ title: 'AI票A' }] })).toBe('どの曲も、もう候補に出ています')
    expect(await prisma.songVote.count({ where: { userId: member.id } })).toBe(0)
  })
})

describe('貼り付け用の文面', () => {
  async function share(actor: Actor, input: Record<string, unknown>) {
    const { seen } = await openChat(actor).say('文面を作って', [{ tools: [{ name: 'get_share_text', input }] }, { text: '作りました' }])
    const [result] = lastResults(seen)
    return result.isError ? { error: result.content } : (JSON.parse(result.content) as { text: string | null; note?: string })
  }

  it('出欠の催促には、未回答の人だけが入る。頼んだ本人は入れない。全員が答えたら作らず、もう始まった予定でも作らない', async () => {
    const admin = await createTestUser('admin')
    const [answered, waiting] = [await createTestUser('member'), await createTestUser('member')]
    const { id } = await createActivity(admin, 'AI催促の練習')
    await prisma.activityParticipant.create({ data: { activityScheduleId: id, userId: answered.id, status: 'no' } })
    const { text } = (await share(admin, { target: 'schedule_reminder', kind: 'activity', id })) as { text: string }
    expect(text).toContain('AI催促の練習')
    expect(text).toContain(waiting.name)
    expect(text).not.toContain(answered.name)
    // 頼んだ本人は、まだ答えていなくても入れない（自分あての催促にしない）
    expect(text).not.toContain(admin.name)
    expect(text).toContain(`/activity-schedules/${id}`)

    // 残っているのが頼んだ本人だけなら、文面を作らずに、そう伝える
    const everyone = await prisma.user.findMany({ select: { id: true } })
    await prisma.activityParticipant.createMany({ data: everyone.filter((user) => user.id !== admin.id).map((user) => ({ activityScheduleId: id, userId: user.id, status: 'yes' })), skipDuplicates: true })
    expect(await share(admin, { target: 'schedule_reminder', kind: 'activity', id })).toEqual({ text: null, note: 'まだなのは頼んだ本人だけなので、催促は要らない' })
    await prisma.activityParticipant.create({ data: { activityScheduleId: id, userId: admin.id, status: 'yes' } })
    expect(await share(admin, { target: 'schedule_reminder', kind: 'activity', id })).toEqual({ text: null, note: '全員が回答済みなので、催促は要らない' })
    const past = await createActivity(admin, 'AI催促の終わった練習', '2038-03-01T19:00:00Z')
    expect(await share(admin, { target: 'schedule_reminder', kind: 'activity', id: past.id })).toEqual({ text: null, note: 'もう始まった予定なので、催促は要らない' })
    expect(await share(admin, { target: 'schedule', kind: 'activity', id: past.id })).toEqual({ text: null, note: '終わった予定なので、案内は要らない' })
    // きょうの予定は、始まる時刻ちょうどから催促を作らない。1分前なら作る。案内は、その日のうちは作る
    const [started, soon] = [await createActivity(admin, 'AI催促の始まった練習', '2038-04-01T12:00:00Z'), await createActivity(admin, 'AI催促のもうすぐの練習', '2038-04-01T12:01:00Z')]
    expect(await share(admin, { target: 'schedule_reminder', kind: 'activity', id: started.id })).toEqual({ text: null, note: 'もう始まった予定なので、催促は要らない' })
    expect(await share(admin, { target: 'schedule', kind: 'activity', id: started.id })).toMatchObject({ text: expect.stringContaining('AI催促の始まった練習') })
    expect(await share(admin, { target: 'schedule_reminder', kind: 'activity', id: soon.id })).toMatchObject({ text: expect.stringContaining('【出欠のお願い】') })
  })

  it('日程調整の催促には、あとから足された候補だけ答えていない人も入る。頼んだ本人は入れない', async () => {
    const [member, partly, waiting] = [await createTestUser('member'), await createTestUser('member'), await createTestUser('member')]
    const dates = ['2038-05-01T13:00:00Z', '2038-05-02T13:00:00Z'].map((date) => ({ startsAt: new Date(date) }))
    const poll = await prisma.poll.create({ data: { title: 'AI足した候補', kind: 'activity', userId: member.id, options: { create: dates } }, select: { id: true, options: { orderBy: { startsAt: 'asc' }, select: { id: true } } } })
    const answer = async (actor: Actor, options: { id: string }[]) =>
      openChat(actor).say('参加で', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: options.map((option) => ({ option_id: option.id, value: 'yes' })) } }] }, { text: '答えました' }])
    await answer(member, poll.options)
    await answer(partly, poll.options)
    const added = await prisma.pollOption.create({ data: { pollId: poll.id, startsAt: new Date('2038-05-03T13:00:00Z') }, select: { id: true } })
    await answer(member, [added])

    const { text } = (await share(member, { target: 'poll_reminder', id: poll.id })) as { text: string }
    expect(text).toContain(partly.name)
    expect(text).not.toContain(member.name)
    // まだ答えていない人が頼んだときも、本人の名前は入れない（未回答でも、一部だけ未回答でも）
    for (const asker of [partly, waiting]) {
      const own = (await share(asker, { target: 'poll_reminder', id: poll.id })) as { text: string }
      expect(own.text).toContain(asker === partly ? waiting.name : partly.name)
      expect(own.text).not.toContain(asker.name)
    }
    const { seen } = await openChat(member).say('だれが答えてない？', [{ tools: [{ name: 'get_poll', input: { id: poll.id } }] }, { text: 'お答えします' }])
    expect(JSON.parse(lastResults(seen)[0].content)).toMatchObject({ partly_answered: [partly.name] })

    // 残っているのが頼んだ本人だけなら、文面を作らずに、そう伝える（全員が答えたときとは、別の知らせ）
    const others = (await prisma.user.findMany({ select: { id: true } })).filter((user) => user.id !== waiting.id)
    await prisma.pollResponse.createMany({ data: others.map((user) => ({ pollId: poll.id, userId: user.id })), skipDuplicates: true })
    const responses = await prisma.pollResponse.findMany({ where: { pollId: poll.id }, select: { id: true } })
    await prisma.pollAnswer.createMany({ data: responses.flatMap((response) => [...poll.options, added].map((option) => ({ responseId: response.id, optionId: option.id, value: 'yes' }))), skipDuplicates: true })
    expect(await share(waiting, { target: 'poll_reminder', id: poll.id })).toEqual({ text: null, note: 'まだなのは頼んだ本人だけなので、催促は要らない' })
    await answer(waiting, [...poll.options, added])
    expect(await share(waiting, { target: 'poll_reminder', id: poll.id })).toEqual({ text: null, note: '全員が回答済みなので、催促は要らない' })

    await prisma.poll.update({ where: { id: poll.id }, data: { status: 'canceled' } })
    for (const target of ['poll', 'poll_reminder']) expect(await share(member, { target, id: poll.id })).toMatchObject({ text: null })
  })

  it('決まった日程調整は、予定のいまの日時を「決定」として返す。予定の日時を直したら、もとの候補には印を付けない', async () => {
    const member = await createTestUser('member')
    const dates = ['2038-05-01T13:00:00Z', '2038-05-02T13:00:00Z'].map((date) => ({ startsAt: new Date(date) }))
    const schedule = await prisma.activitySchedule.create({ data: { title: 'AI決定の練習', date: dates[0].startsAt, userId: member.id }, select: { id: true } })
    const poll = await prisma.poll.create({
      data: { title: 'AI決定', kind: 'activity', status: 'decided', userId: member.id, activityScheduleId: schedule.id, options: { create: dates } },
      select: { id: true, options: { orderBy: { startsAt: 'asc' }, select: { id: true } } },
    })
    await prisma.poll.update({ where: { id: poll.id }, data: { decidedOptionId: poll.options[0].id } })
    const read = async () => {
      const { seen } = await openChat(member).say('いつに決まった？', [{ tools: [{ name: 'get_poll', input: { id: poll.id } }] }, { text: 'お答えします' }])
      return JSON.parse(lastResults(seen)[0].content) as { title: string; decided: string | null; schedule_deleted: boolean; options: { decided: boolean }[] }
    }
    expect(await read()).toMatchObject({ title: 'AI決定の練習', decided: '2038年5月1日(土) 13:00', schedule_deleted: false, options: [{ decided: true }, { decided: false }] })

    // 予定を、候補に無い日時に直す
    await prisma.activitySchedule.update({ where: { id: schedule.id }, data: { date: new Date('2038-05-08T14:00:00Z'), endsAt: new Date('2038-05-08T17:00:00Z') } })
    expect(await read()).toMatchObject({ decided: '2038年5月8日(土) 14:00〜17:00', options: [{ decided: false }, { decided: false }] })

    // 予定が消されたら、選んだ候補の日時に戻り、消されたことが分かる
    await prisma.activitySchedule.delete({ where: { id: schedule.id } })
    expect(await read()).toMatchObject({ title: 'AI決定', decided: '2038年5月1日(土) 13:00', schedule: null, schedule_deleted: true, options: [{ decided: true }, { decided: false }] })
    // 一覧でも、消されたことが分かる
    const { seen } = await openChat(member).say('決まっている日程は？', [{ tools: [{ name: 'list_polls', input: {} }] }, { text: 'お答えします' }])
    const listed = JSON.parse(lastResults(seen)[0].content) as { polls?: { id: string }[] } | { id: string }[]
    expect((Array.isArray(listed) ? listed : listed.polls)?.find((p) => p.id === poll.id)).toMatchObject({ schedule: null, schedule_deleted: true })
  })

  it('ログインせずに答えた本人が、1日だけ直しても、ほかの日の回答とコメントは残る', async () => {
    const member = await createTestUser('member')
    const dates = ['2038-05-01T13:00:00Z', '2038-05-02T13:00:00Z'].map((date) => ({ startsAt: new Date(date) }))
    const poll = await prisma.poll.create({ data: { title: 'AI答え直し', kind: 'activity', userId: member.id, options: { create: dates } }, select: { id: true, options: { orderBy: { startsAt: 'asc' }, select: { id: true } } } })
    const [first, second] = poll.options.map((option) => option.id)
    await prisma.pollGuest.create({ data: { pollId: poll.id, name: member.name!, comment: '20時から', answers: { create: [first, second].map((optionId) => ({ optionId, value: 'yes' })) } } })
    // 別の人が入れたものかもしれないので、引き継ぐ前に見せる
    const chat = openChat(member)
    const { confirm } = await chat.say('2日目は△にして', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: second, value: 'maybe' }] } }] }])
    expect(confirm).toMatchObject({ items: [{ rows: [{ label: '回答' }, { label: 'コメント', value: '20時から' }], warnings: [expect.stringContaining(`「${member.name}」の回答を、自分の回答にします`), expect.stringContaining('URL を知っている人')] }] })
    await chat.approve(confirm, [{ text: '直しました' }])
    const [saved] = await prisma.pollResponse.findMany({ where: { pollId: poll.id }, select: { comment: true, answers: { select: { optionId: true, value: true } } } })
    expect(saved.comment).toBe('20時から')
    expect(Object.fromEntries(saved.answers.map(({ optionId, value }) => [optionId, value]))).toEqual({ [first]: 'yes', [second]: 'maybe' })
    expect(await prisma.pollGuest.count({ where: { pollId: poll.id } })).toBe(0)
  })

  it('ログインせずに入れた回答を、そのまま自分の回答にする頼みは、何も指定しなくても、確認の枠を出して引き継ぐ', async () => {
    const member = await createTestUser('member')
    const poll = await prisma.poll.create({ data: { title: 'AIそのまま引き継ぐ', kind: 'activity', userId: member.id, options: { create: [{ startsAt: new Date('2038-05-01T13:00:00Z') }] } }, select: { id: true, options: { select: { id: true } } } })
    await prisma.pollGuest.create({ data: { pollId: poll.id, name: member.name!, comment: '20時から', answers: { create: [{ optionId: poll.options[0].id, value: 'yes' }] } } })
    const chat = openChat(member)
    const { confirm } = await chat.say('名前だけで答えた分を、自分の回答にして', [{ tools: [{ name: 'answer_poll', input: { id: poll.id } }] }])
    expect(confirm).toMatchObject({ items: [{ rows: [{ label: '回答' }, { label: 'コメント', value: '20時から' }], warnings: [expect.stringContaining(`「${member.name}」の回答を、自分の回答にします`), expect.anything()] }] })
    await chat.approve(confirm, [{ text: '引き継ぎました' }])
    expect(await prisma.pollResponse.findMany({ where: { pollId: poll.id }, select: { userId: true, comment: true, answers: { select: { value: true } } } })).toEqual([{ userId: member.id, comment: '20時から', answers: [{ value: 'yes' }] }])
    expect(await prisma.pollGuest.count({ where: { pollId: poll.id } })).toBe(0)
  })

  it('日程調整の詳しい内容には、候補ごとの名前と、頼んだ人の回答が分けて入る', async () => {
    const [me, other] = [await createTestUser('member'), await createTestUser('member')]
    const dates = ['2038-05-01T13:00:00Z', '2038-05-02T13:00:00Z'].map((date) => ({ startsAt: new Date(date) }))
    const poll = await prisma.poll.create({ data: { title: 'AI回答の内訳', kind: 'activity', userId: me.id, options: { create: dates } }, select: { id: true, options: { orderBy: { startsAt: 'asc' }, select: { id: true } } } })
    const [first, second] = poll.options.map((option) => option.id)
    await prisma.pollResponse.create({ data: { pollId: poll.id, userId: other.id, comment: '遅れるかも', answers: { create: [{ optionId: first, value: 'yes' }, { optionId: second, value: 'no' }] } } })
    await prisma.pollResponse.create({ data: { pollId: poll.id, userId: me.id, answers: { create: [{ optionId: first, value: 'maybe' }, { optionId: second, value: 'no' }] } } })
    const { seen } = await openChat(me).say('2日に来られない人は？', [{ tools: [{ name: 'get_poll', input: { id: poll.id } }] }, { text: 'お答えします' }])
    expect(JSON.parse(lastResults(seen)[0].content)).toMatchObject({
      options: [{ yes: 1, maybe: 1, no: 0 }, { yes: 0, maybe: 0, no: 2 }],
      names: [
        { yes: [other.name], maybe: [me.name], no: [] },
        { yes: [], maybe: [], no: expect.arrayContaining([me.name, other.name]) },
      ],
      my_answers: ['5月1日(土) 13:00 △', '5月2日(日) 13:00 ×'],
      comments: [{ name: other.name, comment: '遅れるかも' }],
    })
  })

  it('ログインせずに答えた人も、集計と名前に入る。文面の URL は、ログインせずに開けるもの。決めたあとの予定にも名前が出る', async () => {
    const [admin, member] = [await createTestUser('admin'), await createTestUser('member')]
    // 催促の文面には、頼んだ本人を入れない。まだ答えていない人が、ほかにも1人いるようにする
    await createTestUser('member')
    const poll = await prisma.poll.create({
      data: { title: 'AIリンクで回答', kind: 'activity', userId: admin.id, options: { create: [{ startsAt: new Date('2038-05-01T13:00:00Z') }] } },
      select: { id: true, shareKey: true, options: { select: { id: true } } },
    })
    const optionId = poll.options[0].id
    for (const name of [member.name!, 'AI登録していない人']) await prisma.pollGuest.create({ data: { pollId: poll.id, name, answers: { create: { optionId, value: 'yes' } } } })

    const { seen } = await openChat(admin).say('だれが答えた？', [{ tools: [{ name: 'get_poll', input: { id: poll.id } }] }, { text: 'お答えします' }])
    const answered = JSON.parse(lastResults(seen)[0].content)
    expect(answered.names[0].yes).toEqual(expect.arrayContaining([member.name, 'AI登録していない人']))
    expect(answered.without_login).toContain('AI登録していない人')
    expect(answered.not_answered).toContain(admin.name)
    expect(answered.not_answered).not.toContain(member.name)
    for (const target of ['poll', 'poll_reminder']) {
      const { text } = (await share(admin, { target, id: poll.id })) as { text: string }
      expect(text).toContain(`/answer/${poll.shareKey}`)
      expect(text).not.toContain(member.name)
    }

    // 答えた人が、登録していない人だけでも、候補は外せない
    const refused = await openChat(admin).say('日を変えて', [{ tools: [{ name: 'update_poll', input: { id: poll.id, options: ['2038-05-08T13:00'] } }] }, { text: 'できませんでした' }])
    expect(refused.confirm).toBeUndefined()
    expect(lastResults(refused.seen)[0]).toMatchObject({ isError: true, content: expect.stringContaining('候補は外せません') })
    const stop = await openChat(admin).say('中止して', [{ tools: [{ name: 'change_poll_status', input: { id: poll.id, action: 'cancel' } }] }])
    expect(stop.confirm).toMatchObject({ items: [{ rows: [{ label: '題名' }, { label: '回答', value: '2名' }] }] })

    const forAdmin = openChat(admin)
    const { confirm } = await forAdmin.say('決めて', [{ tools: [{ name: 'decide_poll', input: { id: poll.id, option_id: optionId } }] }])
    expect(confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([{ label: '回答', value: '参加 2名、未定 0名、不参加 0名' }]), warnings: expect.arrayContaining([expect.stringContaining(`同じ名前のメンバーの出欠になります: ${member.name}`)]) }] })
    await forAdmin.approve(confirm, [{ text: '決めました' }])
    const { activityScheduleId } = await prisma.poll.findUniqueOrThrow({ where: { id: poll.id }, select: { activityScheduleId: true } })
    const after = await openChat(admin).say('だれが来る？', [{ tools: [{ name: 'get_schedule', input: { kind: 'activity', id: activityScheduleId } }] }, { text: 'お答えします' }])
    expect(JSON.parse(lastResults(after.seen)[0].content)).toMatchObject({ attendees: [{ name: member.name, status: '参加' }], without_login: [{ name: 'AI登録していない人', status: '参加' }] })
  })

  it('集金の催促には、まだの人と金額が入る。頼んだ本人は入れない。全員済みなら作らない。メンバーには作らない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const entries = { create: [{ name: 'AI済みの人', amount: 700, settledAt: now }, { name: 'AIまだの人', amount: 900 }, { name: admin.name!, amount: 500, userId: admin.id }] }
    const { id } = await prisma.feeSheet.create({ data: { title: 'AI催促の集金', direction: 'collect', userId: admin.id, entries }, select: { id: true } })
    const { text } = (await share(admin, { target: 'fee_reminder', id })) as { text: string }
    expect(text).toContain('AIまだの人')
    expect(text).toContain('900円')
    expect(text).not.toContain('AI済みの人')
    // 集める本人の分は、まだでも書かない
    expect(text).not.toContain(admin.name)
    expect(text).not.toContain('500円')
    expect(text).toContain(`/fees/${id}`)
    expect(await share(member, { target: 'fee_reminder', id })).toEqual({ error: '集金の催促の文面を作れるのは管理者だけです' })
    // 残っているのが頼んだ本人の分だけなら、文面を作らずに、そう伝える
    await prisma.feeEntry.updateMany({ where: { sheetId: id, userId: null }, data: { settledAt: now } })
    expect(await share(admin, { target: 'fee_reminder', id })).toEqual({ text: null, note: 'まだなのは頼んだ本人だけなので、催促は要らない' })
    await prisma.feeEntry.updateMany({ where: { sheetId: id }, data: { settledAt: now } })
    expect(await share(admin, { target: 'fee_reminder', id })).toEqual({ text: null, note: '全員が済んでいるので、催促は要らない' })
  })

  it('候補の無い曲の投票では、催促を作らない', async () => {
    const member = await createTestUser('member')
    const { id } = await prisma.songPoll.create({ data: { title: 'AI候補の無い投票', userId: member.id }, select: { id: true } })
    expect(await share(member, { target: 'song_poll_reminder', id })).toEqual({ text: null, note: expect.stringContaining('候補がまだ無い') })
    expect(await share(member, { target: 'song_poll', id })).toEqual({ text: expect.stringContaining('AI候補の無い投票') })
  })

  it('曲の投票の催促には、まだ投票していない人が入る。頼んだ本人は入れない', async () => {
    const [asker, waiting] = [await createTestUser('member'), await createTestUser('member')]
    const { id, candidates } = await prisma.songPoll.create({ data: { title: 'AI催促の投票', userId: asker.id, candidates: { create: { title: 'AI催促の曲', userId: asker.id } } }, select: { id: true, candidates: { select: { id: true } } } })
    const { text } = (await share(asker, { target: 'song_poll_reminder', id })) as { text: string }
    expect(text).toContain(waiting.name)
    expect(text).not.toContain(asker.name)

    // 残っているのが頼んだ本人だけなら、文面を作らずに、そう伝える（全員が投票したときとは、別の知らせ）
    const vote = (userIds: string[]) => prisma.songVote.createMany({ data: userIds.map((userId) => ({ candidateId: candidates[0].id, userId, value: 'good' })), skipDuplicates: true })
    await vote((await prisma.user.findMany({ select: { id: true } })).flatMap((user) => (user.id === asker.id ? [] : [user.id])))
    expect(await share(asker, { target: 'song_poll_reminder', id })).toEqual({ text: null, note: 'まだなのは頼んだ本人だけなので、催促は要らない' })
    await vote([asker.id])
    expect(await share(asker, { target: 'song_poll_reminder', id })).toEqual({ text: null, note: '全員が投票済みなので、催促は要らない' })
  })

  it('招待の文面は、メンバーでも作れて、登録の画面の URL が入る', async () => {
    expect(await share(await createTestUser('member'), { target: 'invite' })).toEqual({ text: expect.stringContaining('/auth/signup') })
  })

  it('決めた名前のほかは、断る', async () => {
    const member = await createTestUser('member')
    for (const target of ['toString', 'unknown', 1]) expect(await share(member, { target })).toEqual({ error: 'target が正しくありません' })
  })
})

it('自己紹介とメールの設定は、本人の分だけを、聞かれたときだけ渡す。名簿には付けない', async () => {
  const [member, other] = [await createTestUser('member'), await createTestUser('member')]
  await prisma.user.update({ where: { id: member.id }, data: { bio: 'AI自分の紹介', emailNotifications: false } })
  await prisma.user.update({ where: { id: other.id }, data: { bio: 'AIほかの人の紹介' } })
  const { seen } = await openChat(member).say('自己紹介に書き足して', [{ tools: [{ name: 'list_members', input: {} }, { name: 'get_my_profile', input: {} }] }, { text: '何を足しますか' }])
  const [members, own] = lastResults(seen)
  expect(members.content).not.toContain('の紹介')
  expect(JSON.parse(own.content)).toMatchObject({ bio: 'AI自分の紹介', email_notifications: false })
})

describe('止まり方', () => {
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

describe('AI からの質問', () => {
  const questions = [
    { question: '候補の日は？', options: ['5月1日(土)', '5月2日(日)'], multiple: true, picker: 'date' },
    { question: '場所は？', options: ['スタジオ梅田'], optional: true },
  ]
  const askUser = { tools: [{ name: 'ask_user', input: { questions } }] }

  it('質問をしたら止まる。答えると、選んだものと、書いた文が、どの質問への答えか分かる形で AI に届く', async () => {
    const chat = openChat(await createTestUser('member'))
    const asked = await chat.say('日程調整を作って', [askUser])
    expect(asked.events.filter((event) => event.type === 'question')).toEqual([
      {
        type: 'question',
        questions: [
          { text: '候補の日は？', options: ['5月1日(土)', '5月2日(日)'], multiple: true, optional: false, picker: 'date' },
          { text: '場所は？', options: ['スタジオ梅田'], multiple: false, optional: true, picker: null },
        ],
      },
    ])
    const { seen } = await chat.send({ type: 'answer', answers: [['5月1日(土)', '5月2日(日)'], []], typed: ['5月の連休も', '駅前のスタジオ'], text: '13時から' }, [{ text: '分かりました' }])
    expect(JSON.parse(lastResults(seen)[0].content)).toEqual({
      answers: [{ question: '候補の日は？', chosen: ['5月1日(土)', '5月2日(日)'], written: '5月の連休も' }, { question: '場所は？', chosen: [], written: '駅前のスタジオ' }],
      written: '13時から',
    })
  })

  it('選択肢の無い質問が1つだけのときは、下の欄に書いた文が、その質問への答えとして届く', async () => {
    const chat = openChat(await createTestUser('member'))
    await chat.say('曲を足して', [{ tools: [{ name: 'ask_user', input: { questions: [{ question: '曲名は？', options: [], optional: true }] } }] }])
    // 「なし」を押したあとに書いたら、書いたほうが答え
    const { seen } = await chat.send({ type: 'answer', answers: [['なし']], typed: [''], text: '朝焼けドライブ' }, [{ text: '分かりました' }])
    expect(JSON.parse(lastResults(seen)[0].content)).toEqual({ answers: [{ question: '曲名は？', chosen: [], written: '朝焼けドライブ' }] })
  })

  it('答えと一緒に選んだ写真は、名前だけを AI に知らせる', async () => {
    const chat = openChat(await createTestUser('admin'))
    await chat.say('活動報告を作って', [{ tools: [{ name: 'ask_user', input: { questions: [{ question: '写真を選んでください', options: [], optional: true }] } }] }])
    chat.files.push({ kind: 'photo', url: `${imagePublicBase()}/event-reports/1766620800000-000000000001.jpg` })
    const { seen } = await chat.send({ type: 'answer', answers: [[]], text: '', added: 1 }, [{ text: '分かりました' }])
    const sent = JSON.stringify(seen[0].messages.at(-1))
    expect(sent).toContain('いま選んだもの: 写真1')
    expect(sent).not.toContain('event-reports')
  })

  it('質問と一緒に選ばれた書き込みは、答えを見るまで行わない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI質問と同時の練習')
    const chat = openChat(admin)
    const together = { tools: [{ name: 'ask_user', input: { questions: [{ question: '参加しますか？', options: ['参加', '不参加'] }] } }, { name: 'answer_attendance', input: { kind: 'activity', id, status: 'yes' } }] }
    const { events, done } = await chat.say('次の練習の出欠を答えたい', [together])
    expect(events.at(-1)?.type).toBe('question')
    expect(done).toEqual([])
    const answered = await chat.send({ type: 'answer', answers: [['不参加']], text: '' }, [{ text: '分かりました' }])
    expect(answered.done).toEqual([])
    expect(lastResults(answered.seen)[1]).toEqual({ content: expect.stringContaining('答えを見てから'), isError: true })
    expect(await prisma.activityParticipant.count({ where: { activityScheduleId: id } })).toBe(0)
  })

  it('質問が読めずに出せないときも、一緒に選ばれた書き込みは行わない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI読めない質問と同時の練習')
    const together = { tools: [{ name: 'answer_attendance', input: { kind: 'activity', id, status: 'yes' } }, { name: 'ask_user', input: { questions: [{ question: '参加しますか？', options: ['あ'.repeat(200)] }] } }] }
    const { seen, done } = await openChat(admin).say('次の練習の出欠を答えたい', [together, { text: '参加しますか' }])
    expect(done).toEqual([])
    expect(lastResults(seen).map(({ isError }) => isError)).toEqual([true, true])
    expect(await prisma.activityParticipant.count({ where: { activityScheduleId: id } })).toBe(0)
  })

  it('質問の道具が2つ選ばれたら、1つ目だけを聞く', async () => {
    const chat = openChat(await createTestUser('member'))
    const ask = (question: string) => ({ name: 'ask_user', input: { questions: [{ question, options: ['a', 'b'] }] } })
    const { events } = await chat.say('日程調整を作って', [{ tools: [ask('1つ目は？'), ask('2つ目は？')] }])
    expect(events.flatMap((event) => (event.type === 'question' ? event.questions.map(({ text }) => text) : []))).toEqual(['1つ目は？'])
    const { seen } = await chat.send({ type: 'answer', answers: [['a']], text: '' }, [{ text: '分かりました' }])
    const [first, second] = lastResults(seen)
    expect(JSON.parse(first.content).answers).toEqual([{ question: '1つ目は？', chosen: ['a'] }])
    expect(second).toEqual({ content: expect.stringContaining('答えを見てから'), isError: true })
  })

  it('質問に答えずに別のことを頼んでも、会話は続く', async () => {
    const chat = openChat(await createTestUser('member'))
    await chat.say('日程調整を作って', [askUser])
    const { seen } = await chat.say('やっぱりやめる', [{ text: '分かりました' }])
    expect(JSON.stringify(seen[0].messages.at(-1))).toContain('利用者が質問に答えずに、次のことを頼んだ')
  })

  it('読めない質問は、画面に出さずに AI に直させる', async () => {
    const chat = openChat(await createTestUser('member'))
    const { events, seen } = await chat.say('日程調整を作って', [{ tools: [{ name: 'ask_user', input: { questions: [] } }] }, { text: 'いつにしますか' }])
    expect(events.some((event) => event.type === 'question')).toBe(false)
    expect(lastResults(seen)[0]).toEqual({ content: 'questions は1〜5個で渡してください', isError: true })
  })
})

describe('会話の中で選んだ写真と動画', () => {
  const photo = (n: number): ChatFile => ({ kind: 'photo', url: `${imagePublicBase()}/event-reports/1766620800000-00000000000${n}.jpg` })
  const video: ChatFile = { kind: 'video', url: `${videoPublicBase()}/videos/1766620800000-000000000001.mp4` }

  it('写真と動画を付けて、活動報告を公開する。URL は AI に渡さず、確認の枠に写真を並べる', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createActivity(admin, 'AI写真つきの練習', '2038-03-20T19:00:00Z')
    const chat = openChat(admin)
    await chat.say('この前の報告を書いて', [{ text: '当日の様子と、写真・動画をください。' }])
    const input = { schedule_kind: 'activity', schedule_id: id, story: '新曲を通しで合わせた。', songs: ['AIの新曲', ' '], guests: ['AI見学の人', ''], photos: ['写真1〜写真2'], videos: ['動画1'], publish: true }
    const { seen, confirm } = await chat.say('新曲を通しで合わせた', [{ tools: [{ name: 'create_report', input }] }], [photo(1), video, photo(2)])
    const asked = JSON.stringify(seen[0].messages)
    expect(asked).toContain('いま選んだもの: 写真1、写真2、動画1')
    expect(asked).not.toContain('event-reports')
    expect(confirm).toMatchObject({
      items: [{ title: '活動報告を公開する', photos: [photo(1).url, photo(2).url], rows: expect.arrayContaining([{ label: '参加メンバー', value: 'AI見学の人', names: true }, { label: '練習した曲', value: '1. AIの新曲', names: true }, { label: '当日の様子', value: '新曲を通しで合わせた。' }, { label: '写真・動画', value: '2枚・1本' }]), warnings: expect.arrayContaining(['公開すると下書きには戻せません']) }],
    })
    expect(await prisma.post.count({ where: { activityScheduleId: id } })).toBe(0)

    const { done } = await chat.approve(confirm, [{ text: '公開しました' }])
    expect(done).toEqual([expect.stringContaining('を公開しました')])
    // 書く画面と同じ見出しになる。中身の無い見出しは付かない
    const content = '📅 日時: 2038年3月20日(土) 19:00\n📍 場所: スタジオ梅田\n👥 参加メンバー\n  AI見学の人\n🎵 練習した曲\n1. AIの新曲\n\n📝 当日の様子\n新曲を通しで合わせた。'
    expect(await prisma.post.findFirstOrThrow({ where: { activityScheduleId: id } })).toMatchObject({ status: 'published', content, images: [photo(1).url, photo(2).url], videoUrls: [video.url] })
    expect(chat.deferred).toEqual(['post.syncVideos', 'post.notify'])
  })

  it('ライブの報告は、課題曲と担当が入る。演奏しなかった曲を外しても、残した曲の担当は消えない。挙げた参加者は本文にも入る', async () => {
    const admin = await createTestUser('admin')
    const singer = await createTestUser('member', { name: 'AI歌う人' })
    const song = (title: string, player = 'AI歌う人') => ({ title, sheetUrl: '', youtubeUrl: '', parts: [{ instrument: 'vocal', player }] })
    const live = await prisma.event.create({ data: { title: 'AI報告のライブ', content: '', date: new Date('2020-05-10T18:00:00Z'), songs: JSON.stringify([song('AI1曲目'), song('AI2曲目', 'AIはじめの人'), song('AI2曲目')]), userId: admin.id } })
    const chat = openChat(admin)
    const input = { schedule_kind: 'event', schedule_id: live.id, songs: ['ＡＩ２曲目', 'AI2曲目', 'AIアンコール'], participants: ['AI歌う人'], guests: ['AI歌う人'] }
    await chat.say('ライブの報告を下書きして。1曲目はやってない', [{ tools: [{ name: 'create_report', input }] }, { text: '作りました' }])
    const post = await prisma.post.findFirstOrThrow({ where: { eventId: live.id }, include: { participants: true } })
    expect(post.content).toContain('👥 参加メンバー\n  AI歌う人\n🎵 演奏した曲\n1. AI2曲目\n  🎤\u00a0AIはじめの人\n2. AI2曲目\n  🎤\u00a0AI歌う人\n3. AIアンコール\n\n')
    expect(post.participants.map(({ userId }) => userId)).toEqual([singer.id])
    await prisma.event.delete({ where: { id: live.id } })
  })

  it('予定の無い報告でも、言われた日時と場所が同じ見出しに入る', async () => {
    const chat = openChat(await createTestUser('admin'))
    const input = { title: 'AI予定の無い報告', date: '2037年12月20日(日)', place: 'AIのスタジオ', story: '集まった。', next_time: '曲を決める。' }
    await chat.say('下書きして', [{ tools: [{ name: 'create_report', input }] }, { text: '作りました' }])
    const { content } = await prisma.post.findFirstOrThrow({ where: { title: 'AI予定の無い報告' } })
    expect(content).toMatch(/^📅 日時: 2037年12月20日\(日\)\n📍 場所: AIのスタジオ\n[^]*📝 当日の様子\n集まった。\n\n💭 次回に向けて\n曲を決める。$/)
  })

  it('予定と違う日時と場所を本文に入れる。登録済みの人を「登録していない人」に入れても、参加者として記録する', async () => {
    const [admin, going, added] = [await createTestUser('admin'), await createTestUser('member', { name: 'AI行くと答えた人' }), await createTestUser('member', { name: 'AIあとから来た人' })]
    const { id } = await createActivity(admin, 'AI日時の違う練習', '2038-03-22T19:00:00Z')
    await prisma.activityParticipant.create({ data: { activityScheduleId: id, userId: going.id, status: 'yes' } })
    const chat = openChat(admin)
    const { confirm } = await chat.say('20時からだった。公開して', [{ tools: [{ name: 'create_report', input: { schedule_kind: 'activity', schedule_id: id, date: '2038年3月22日(月) 20:00', place: 'AI別のスタジオ', guests: ['AIあとから来た人', 'AI見学'], publish: true } }] }])
    // 本文の名前と記録する人が違うときは、両方を見せる
    expect(confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([{ label: '予定', value: 'AI日時の違う練習、2038年3月22日(月) 19:00' }, { label: '日時', value: '2038年3月22日(月) 20:00' }, { label: '場所', value: 'AI別のスタジオ' }, { label: '参加メンバー', value: 'AI行くと答えた人、AIあとから来た人、AI見学', names: true }, { label: '登録済みの人', value: 'AI行くと答えた人、AIあとから来た人', names: true }]) }] })
    await chat.approve(confirm, [{ text: '公開しました' }])
    const post = await prisma.post.findFirstOrThrow({ where: { activityScheduleId: id }, include: { participants: true } })
    expect(post.participants.map(({ userId }) => userId).sort()).toEqual([going.id, added.id].sort())
  })

  it('参加した人だけを変えると、本文の名前も変わる（つめた名前で伝えられても見つける）。空の見出しが消えるだけなら「短くなる」と言わない', async () => {
    const [admin, singer] = [await createTestUser('admin'), await createTestUser('member', { name: 'AI残る 人' }), await createTestUser('member', { name: 'AI外す人' })]
    const { id } = await createActivity(admin, 'AI参加者の練習', '2038-03-21T19:00:00Z')
    const chat = openChat(admin)
    await chat.say('下書きして', [{ tools: [{ name: 'create_report', input: { schedule_kind: 'activity', schedule_id: id, participants: ['AI残る 人', 'AI外す人'], guests: ['AI見学'] } }] }, { text: '作りました' }])
    const post = await prisma.post.findFirstOrThrow({ where: { activityScheduleId: id } })
    const read = await chat.say('見せて', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: 'こちらです' }])
    const { version } = JSON.parse(lastResults(read.seen)[0].content) as { version: string }
    const { confirm } = await chat.say('外して公開して', [{ tools: [{ name: 'update_post', input: { id: post.id, version, participants: ['AI残る人', 'AI残る 人'], publish: true } }] }])
    expect(confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([{ label: '参加メンバー', value: 'AI残る人、AI見学', names: true }]), warnings: expect.not.arrayContaining(['本文が今の半分より短くなります']) }] })
    // 外す人は「外れる参加者」に出す。選び直しで変わる本文の名前の行は、消える行に数えない
    expect(confirm).toMatchObject({ items: [{ rows: expect.arrayContaining([{ label: '外れる参加者', value: 'AI外す人' }]) }] })
    expect(confirm).toMatchObject({ items: [{ rows: expect.not.arrayContaining([expect.objectContaining({ label: '下書きから消える行' })]) }] })
    await chat.approve(confirm, [{ text: '公開しました' }])
    const saved = await prisma.post.findUniqueOrThrow({ where: { id: post.id }, include: { participants: true } })
    expect(saved.content).toBe('📅 日時: 2038年3月21日(日) 19:00\n📍 場所: スタジオ梅田\n👥 参加メンバー\n  AI残る人　AI見学')
    expect(saved.participants.map(({ userId }) => userId)).toEqual([singer.id])
  })

  it('下書きを公開するとき、下書きから消える行と外れる参加者があれば、確認の枠に出す（ほかの人の下書きを、気づかずに削らない）。無ければ出さない', async () => {
    const [admin, writer, leaving] = [await createTestUser('admin'), await createTestUser('admin'), await createTestUser('member', { name: 'AI外れる人' })]
    const content = '📝 当日の様子\n新曲を合わせた。\nテンポは 120 で確かめた。'
    const post = await prisma.post.create({
      data: { title: 'AIほかの人の下書き', content, youtubeUrls: [], videoUrls: [], images: [], status: 'draft', userId: writer.id, participants: { create: { userId: leaving.id, status: 'participating' } } },
      select: { id: true },
    })
    const publish = async (input: Record<string, unknown>) => {
      const chat = openChat(admin)
      const read = await chat.say('見せて', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: 'こちらです' }])
      const { version } = JSON.parse(lastResults(read.seen)[0].content) as { version: string }
      return (await chat.say('公開して', [{ tools: [{ name: 'update_post', input: { id: post.id, version, publish: true, ...input } }] }])).confirm
    }
    const lost = ['下書きの題名', '下書きから消える行', '外れる参加者']
    const warning = '下書きから変わる・消えるものがあります'
    // そのまま公開する・行を足すだけなら、出さない
    for (const input of [{}, { content: `${content}\n楽しかった。` }]) {
      const confirm = await publish(input)
      expect(confirm).toMatchObject({ items: [{ title: '活動報告を公開する', warnings: expect.not.arrayContaining([warning]) }] })
      expect(confirm?.items[0].rows.map((row) => row.label).filter((label) => lost.includes(label))).toEqual([])
    }
    expect(await publish({ title: 'AI題名を変えた', content: '📝 当日の様子\n新曲を通しで合わせた。', participants: [] })).toMatchObject({
      items: [
        {
          title: '活動報告を公開する',
          rows: expect.arrayContaining([{ label: '題名', value: 'AI題名を変えた' }, { label: '下書きの題名', value: 'AIほかの人の下書き' }, { label: '下書きから消える行', value: '新曲を合わせた。\nテンポは 120 で確かめた。' }, { label: '外れる参加者', value: 'AI外れる人' }]),
          warnings: expect.arrayContaining([warning]),
        },
      ],
    })
    // 確認の枠を出しただけでは、下書きは変わらない
    expect(await prisma.post.findUniqueOrThrow({ where: { id: post.id }, select: { content: true, status: true } })).toEqual({ content, status: 'draft' })
  })

  it('下書きを公開するとき、参加した人と本文を一緒に変えても、消えていない名前を「下書きから消える行」に出さない。落とした人の名前だけを出す', async () => {
    const [admin, kenta, sakura, yuki] = [await createTestUser('admin'), await createTestUser('member', { name: 'AI公開けんた' }), await createTestUser('member', { name: 'AI公開さくら' }), await createTestUser('member', { name: 'AI公開ゆうき' })]
    // 曲の名前が、参加者の名前と同じ（外す人の名前と、同じ文字の行がある）
    const body = (names: string, song = 'AI公開さくら') => `👥 参加メンバー\n  ${names}\n\n🎵 練習した曲\n${song}\n\n📝 当日の様子\n合わせた。`
    const post = await prisma.post.create({
      data: {
        title: 'AI名前の行のある下書き',
        content: body('AI公開けんた　AI公開さくら　西村さん（見学）'),
        youtubeUrls: [],
        videoUrls: [],
        images: [],
        status: 'draft',
        userId: admin.id,
        participants: { create: [kenta, sakura].map(({ id }) => ({ userId: id, status: 'participating' })) },
      },
      select: { id: true },
    })
    const rows = async (input: Record<string, unknown>) => {
      const chat = openChat(admin)
      const read = await chat.say('見せて', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: 'こちらです' }])
      const { version } = JSON.parse(lastResults(read.seen)[0].content) as { version: string }
      const { confirm } = await chat.say('公開して', [{ tools: [{ name: 'update_post', input: { id: post.id, version, publish: true, ...input } }] }])
      return Object.fromEntries((confirm?.items[0].rows ?? []).map((row) => [row.label, row.value]))
    }
    // 人を足して、名前を並べ直しただけ。だれも消えていない
    const added = await rows({ participants: [kenta.name, sakura.name, yuki.name], content: body('AI公開ゆうき　AI公開けんた　AI公開さくら　西村さん（見学）') })
    expect(added).not.toHaveProperty('下書きから消える行')
    expect(added).not.toHaveProperty('外れる参加者')
    // 参加者を1人外し、本文からは、その人と、手で足してあった人を落とした
    const dropped = await rows({ participants: [kenta.name], content: body('AI公開けんた') })
    expect(dropped).toMatchObject({ 下書きから消える行: '西村さん（見学）', 外れる参加者: 'AI公開さくら' })
    // 参加者だけを外した（本文は、サイトが名前を合わせる）
    const only = await rows({ participants: [kenta.name] })
    expect(only).toMatchObject({ 外れる参加者: 'AI公開さくら' })
    expect(only).not.toHaveProperty('下書きから消える行')
    // 全員を外しても、「参加メンバー」の見出しだけが「消える行」に出ない
    const none = await rows({ participants: [], content: '🎵 練習した曲\nAI公開さくら\n\n📝 当日の様子\n合わせた。\n西村さん（見学）も来た。' })
    expect(none).toMatchObject({ 下書きから消える行: '西村さん（見学）', 外れる参加者: 'AI公開けんた、AI公開さくら' })
    // 外す人と同じ名前の曲も落としたら、曲のほうは「消える行」に出す（外す人1人につき、1回だけ引く）
    const song = await rows({ participants: [kenta.name], content: body('AI公開けんた　西村さん（見学）', '春よ来い') })
    expect(song).toMatchObject({ 下書きから消える行: 'AI公開さくら', 外れる参加者: 'AI公開さくら' })
  })

  it('報告への写真は足すだけで、前からあるものは残る', async () => {
    const admin = await createTestUser('admin')
    const post = await prisma.post.create({ data: { title: 'AI写真を足す', content: '本文', youtubeUrls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'], videoUrls: [], images: [photo(3).url], status: 'published', userId: admin.id }, select: { id: true } })
    const chat = openChat(admin)
    const read = await chat.say('見せて', [{ tools: [{ name: 'get_post', input: { id: post.id } }] }, { text: 'こちらです' }])
    const { version } = JSON.parse(lastResults(read.seen)[0].content) as { version: string }
    const { confirm } = await chat.say('これも足して', [{ tools: [{ name: 'update_post', input: { id: post.id, version, photos: ['写真1'] } }] }], [photo(4)])
    expect(confirm).toMatchObject({ items: [{ rows: [{ label: '写真', value: '1枚 → 2枚' }], photos: [photo(4).url] }] })
    await chat.approve(confirm, [{ text: '足しました' }])
    expect(await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({ images: [photo(3).url, photo(4).url], youtubeUrls: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'] })
    expect(chat.deferred).toEqual(['post.syncVideos'])
  })

  it('選ばれていない写真や、サイトの保存先に無い写真では、確認を出さずに断る', async () => {
    const admin = await createTestUser('admin')
    const chat = openChat(admin)
    const report = (photos: string[]) => ({ tools: [{ name: 'create_report', input: { title: 'AI無い写真', story: '本文', photos, publish: true } }] })
    const none = await chat.say('報告を公開して', [report(['写真1']), { text: '選んでください' }])
    expect(lastResults(none.seen)[0]).toMatchObject({ content: expect.stringContaining('写真はまだ選ばれていません'), isError: true })
    const outside = await chat.say('これで', [report(['写真1']), { text: 'できませんでした' }], [{ kind: 'photo', url: 'https://evil.example/1.jpg' }])
    expect(outside.confirm).toBeUndefined()
    expect(lastResults(outside.seen).at(-1)).toMatchObject({ isError: true })
    expect(await prisma.post.count({ where: { title: 'AI無い写真' } })).toBe(0)
  })

  it('保存先から消えた写真・動画は、もう付けられない。どれが無いかを AI に返す', async () => {
    const admin = await createTestUser('admin')
    const chat = openChat(admin)
    const youtube: ChatFile = { kind: 'video', url: 'https://www.youtube.com/watch?v=itGoneVid01' }
    mockGone.add(photo(5).url).add(video.url)
    const report = { title: 'AI消えた写真', story: '本文', photos: ['写真1〜写真2'], videos: ['動画1〜動画2'], publish: true }
    const { confirm, seen } = await chat.say('もう一度公開して', [{ tools: [{ name: 'create_report', input: report }] }, { text: '選び直してください' }], [photo(5), photo(6), video, youtube])
    mockGone.clear()
    expect(confirm).toBeUndefined()
    // YouTube に上げた動画は、サイトの記録に無ければ、消えたものとして扱う
    expect(lastResults(seen)[0]).toMatchObject({ content: expect.stringContaining('写真1・動画1・動画2は、もう保存先にありません'), isError: true })
  })

  it('メンバーは、選んだ写真を自分のアイコンにできる。ほかの人の写真は使えない', async () => {
    const [member, other] = [await createTestUser('member'), await createTestUser('member')]
    const avatar = (userId: string, n: number): ChatFile => ({ kind: 'photo', url: `${imagePublicBase()}/avatars/${userId}_176662080000${n}.jpg` })
    await prisma.user.update({ where: { id: member.id }, data: { avatarUrl: avatar(member.id, 1).url } })
    const chat = openChat(member)
    const { confirm } = await chat.say('アイコンにして', [{ tools: [{ name: 'set_my_avatar', input: { photo: '写真1' } }] }], [avatar(member.id, 2)])
    expect(confirm).toMatchObject({ items: [{ title: '自分のアイコンを変更する', photos: [avatar(member.id, 2).url] }] })
    await chat.approve(confirm, [{ text: '変えました' }])
    expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).avatarUrl).toBe(avatar(member.id, 2).url)
    expect(chat.deferred).toEqual(['members.removeAvatar'])

    // 会話の中で選んだ写真は、差し替えても消さない。「やっぱり前のに」と戻せる
    for (const [name, picked] of [['写真2', [avatar(member.id, 4)]], ['写真1', []]] as const) {
      const next = await chat.say('こっちにして', [{ tools: [{ name: 'set_my_avatar', input: { photo: name } }] }], [...picked])
      await chat.approve(next.confirm, [{ text: '変えました' }])
    }
    expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).avatarUrl).toBe(avatar(member.id, 2).url)
    expect(chat.deferred).toEqual(['members.removeAvatar'])

    const wrong = await chat.say('こっちにして', [{ tools: [{ name: 'set_my_avatar', input: { photo: '写真3' } }] }], [avatar(other.id, 3)])
    const refused = await chat.approve(wrong.confirm, [{ text: 'できませんでした' }])
    expect(refused.done).toEqual([])
    expect(lastResults(refused.seen)[0]).toMatchObject({ content: expect.stringContaining('アイコンの画像が正しくありません'), isError: true })
  })
})

describe('サイトそのものの操作', () => {
  let savedKey: string | undefined
  beforeAll(() => {
    savedKey = process.env.RESEND_API_KEY
    process.env.RESEND_API_KEY = 're_integration_mocked'
  })
  afterAll(() => {
    process.env.RESEND_API_KEY = savedKey
  })

  it('パスワードのメールは、確認してから自分に送る。続けて頼まれても送り直さず、送ったとも言わない', async () => {
    const chat = openChat(await createTestUser('member'))
    const mail = { tools: [{ name: 'send_password_mail', input: {} }] }
    const first = await chat.say('パスワードを変えたい', [mail])
    expect(first.confirm).toMatchObject({ items: [{ title: 'パスワードを決め直すメールを自分に送る' }] })
    expect(mockMail).not.toHaveBeenCalled()
    expect((await chat.approve(first.confirm, [{ text: '送りました' }])).done).toEqual(['パスワードを決め直すメールを送りました'])
    expect(mockMail).toHaveBeenCalledTimes(1)

    const second = await chat.approve((await chat.say('届かない', [mail])).confirm, [{ text: '届いているメールを使ってください' }])
    expect(second.done).toEqual([])
    expect(lastResults(second.seen)[0]).toMatchObject({ content: expect.stringContaining('送り直していません'), isError: true })
    expect(mockMail).toHaveBeenCalledTimes(1)
  })

  it('バックアップは、確認してから足すだけ。期限の切れた控えも消さない', async () => {
    const admin = await createTestUser('site_admin')
    for (let day = 2; day <= 12; day++) mockBackups.push({ key: backupKey(new Date(Date.UTC(2037, 10, day, 19)), 'auto', '0123456789abcdef'), size: 2048 })
    const chat = openChat(admin)
    const state = await chat.say('バックアップは動いてる？', [{ tools: [{ name: 'get_backup', input: {} }] }, { text: '止まっています' }])
    expect(JSON.parse(lastResults(state.seen)[0].content)).toMatchObject({ auto: '止まっている', total: 11, latest: { kind: '自動' } })

    const { confirm } = await chat.say('いま保存して', [{ tools: [{ name: 'take_backup', input: {} }] }])
    expect(mockBackups).toHaveLength(11)
    const taken = await chat.approve(confirm, [{ text: '保存しました' }])
    expect(taken.done).toEqual(['バックアップを保存しました'])
    expect(mockBackups).toHaveLength(12)
    // 直前に調べた「最新」と見比べられるように、保存した時刻と大きさ、見る画面を返す
    expect(JSON.parse(lastResults(taken.seen)[0].content)).toEqual({ ok: true, at: expect.stringContaining('2038年4月1日'), size: expect.any(String), path: '/backup' })
    expect(deleteBackup).not.toHaveBeenCalled()
    // 画面の「今すぐ保存」なら、同じ状態で期限切れを片付ける
    await takeBackupNow(admin, now)
    expect(deleteBackup).toHaveBeenCalled()
  })

  it('動画の状態を調べる。まだ報告に付いていない動画の題名（ファイル名）は、AI に渡さない', async () => {
    const admin = await createTestUser('admin')
    const [used, unused] = ['itListVid01', 'itListVid02']
    await prisma.youTubeVideo.createMany({ data: [used, unused].map((id) => ({ id, channelId: 'UCintegration', title: 'IMG_ひみつ.MOV' })) })
    try {
      await prisma.post.create({ data: { title: 'AI動画の状態', content: '本文', youtubeUrls: [`https://www.youtube.com/watch?v=${used}`], status: 'published', userId: admin.id } })
      const { seen } = await openChat(admin).say('動画は再生できる？', [{ tools: [{ name: 'list_videos', input: {} }] }, { text: '分かりません' }])
      const [{ content, isError }] = lastResults(seen)
      expect(isError).toBe(false)
      expect(JSON.parse(content)).toMatchObject({ youtube: 'つないでいない', videos: expect.arrayContaining([expect.objectContaining({ post: { title: 'AI動画の状態', path: expect.stringMatching(/^\/posts\//) }, thumbnail: expect.stringContaining('まだ無い') }), expect.objectContaining({ post: 'どの報告にも付いていない' })]) })
      expect(content).not.toContain('ひみつ')
    } finally {
      await prisma.youTubeVideo.deleteMany({ where: { id: { in: [used, unused] } } })
    }
  })
})

describe('消えると戻せないもの', () => {
  it('回答の集まった日程調整からは、候補を外せない。足すことはできる', async () => {
    const member = await createTestUser('member')
    const poll = await prisma.poll.create({ data: { title: 'AI候補を外す', kind: 'activity', userId: member.id, options: { create: [{ startsAt: new Date('2038-05-01T13:00:00Z') }, { startsAt: new Date('2038-05-02T13:00:00Z') }] } }, select: { id: true, options: { select: { id: true } } } })
    const chat = openChat(member)
    await chat.say('1つ目は参加', [{ tools: [{ name: 'answer_poll', input: { id: poll.id, answers: [{ option_id: poll.options[0].id, value: 'yes' }] } }] }, { text: '答えました' }])
    const update = (options: string[]) => ({ tools: [{ name: 'update_poll', input: { id: poll.id, options } }] })
    const removing = await chat.say('2日を外して', [update(['2038-05-01T13:00']), { text: 'できませんでした' }])
    expect(removing.confirm).toBeUndefined()
    expect(lastResults(removing.seen).at(-1)).toMatchObject({ content: expect.stringContaining('候補は外せません'), isError: true })
    const adding = await chat.say('3日も足して', [update(['2038-05-01T13:00', '2038-05-02T13:00', '2038-05-03T13:00'])])
    // 前からある候補は並べず、足す日だけを見せる
    expect(adding.confirm).toMatchObject({ items: [{ rows: [{ label: '候補', value: expect.stringMatching(/^足す: .*5月3日.*13:00$/) }], warnings: [] }] })
    await chat.decline(adding.confirm, [{ text: 'やめました' }])
    // 中止と再開の言い方
    const canceling = await chat.say('やっぱり中止', [{ tools: [{ name: 'change_poll_status', input: { id: poll.id, action: 'cancel' } }] }])
    expect(canceling.confirm).toMatchObject({ items: [{ title: '日程調整を中止する' }] })
    expect((await chat.approve(canceling.confirm, [{ text: '中止しました' }])).done).toEqual(['日程調整「AI候補を外す」を中止しました'])
    const reopening = await chat.say('再開して', [{ tools: [{ name: 'change_poll_status', input: { id: poll.id, action: 'reopen' } }] }])
    expect(reopening.confirm).toMatchObject({ items: [{ title: '日程調整の受付を再開する' }] })
    expect((await chat.approve(reopening.confirm, [{ text: '再開しました' }])).done).toEqual(['日程調整「AI候補を外す」の受付を再開しました'])
    // 再開の確認を出している間に、ほかの人が決めて、その予定が削除されたら、承認しても戻さない（承認のときに、状態を見直す。決めたものを戻すのは、日程調整の画面で）
    await prisma.poll.update({ where: { id: poll.id }, data: { status: 'canceled' } })
    const late = await chat.say('もう一度再開して', [{ tools: [{ name: 'change_poll_status', input: { id: poll.id, action: 'reopen' } }] }])
    const decided = { status: 'decided', decidedOptionId: poll.options[0].id, activityScheduleId: 'deleted-schedule' } as const
    await prisma.poll.update({ where: { id: poll.id }, data: decided })
    const refused = await chat.approve(late.confirm, [{ text: 'できませんでした' }])
    expect(refused.done).toEqual([])
    expect(lastResults(refused.seen)[0]).toMatchObject({ content: 'この日程調整は「決定」なので、受付を再開できません', isError: true })
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject(decided)
  })
})

describe('使用量の上限', () => {
  const [session, week] = [PERIODS.session, PERIODS.week]
  const OUTPUT_PRICE = 20
  const REACHED = '5時間の上限に達しました'
  /** 決まった量を使う返事 */
  const spending = (amount: number): Turn[] => [{ text: 'はい', output: amount / OUTPUT_PRICE }]
  /** 決まった量を使って、道具を選ぶ返事 */
  const looking = (amount: number): Turn[] => [{ tools: [{ name: 'list_members', input: {} }], output: amount / OUTPUT_PRICE }]
  const making = (title: string): Turn[] => [{ tools: [{ name: 'create_poll', input: pollInput(title) }] }]
  const later = (ms: number) => new Date(now.getTime() + ms)
  let serial = 0
  const newDevice = () => `00000000-0000-4000-8000-${Date.now().toString(16).padStart(8, '0').slice(-8)}${(serial++).toString(16).padStart(4, '0')}`
  /** 例示用の IP アドレス（RFC 5737） */
  const newAddress = () => `198.51.100.${1 + (serial++ % 250)}`
  const percents = async (actor: Actor, at = now) => (await getUsage(actor.id, { device: null, address: 'unknown' }, at)).bars.map(({ percent }) => percent)
  /** ユーザーごとに数えた量（5時間・1週間） */
  async function counts(actor: Actor): Promise<number[]> {
    const keys = [rateLimitKey('assistant-user-session', actor.id), rateLimitKey('assistant-user-week', actor.id)]
    const rows = await prisma.rateLimit.findMany({ where: { key: { in: keys } } })
    return keys.map((key) => rows.find((row) => row.key === key)?.count ?? 0)
  }

  beforeEach(() => prisma.rateLimit.deleteMany({ where: { key: { in: [...usedCounters] } } }))

  it('使った分だけ増える。5時間の上限に達したら、AI を呼ばずに断り、戻る時刻を伝える。5時間たてば0から', async () => {
    const member = await createTestUser('member')
    const { usage } = await openChat(member).say('こんにちは', spending(session.limit / 4))
    expect(usage).toMatchObject({ usage: { bars: [{ label: '5時間', percent: 25, resets: { at: later(session.ms).getTime(), label: '17:00' } }, { label: '1週間', percent: 8 }] } })
    expect(await counts(member)).toEqual([session.limit / 4, session.limit / 4])
    // 上限の手前なら受け付ける（この頼みで上限に達する）
    await openChat(member).say('もう1つ', spending((session.limit / 4) * 3))
    await expect(openChat(member).say('さらに', [])).rejects.toThrow('5時間の上限に達しました。17:00 に戻ります。')
    // 断った分は数えない
    expect(await counts(member)).toEqual([session.limit, session.limit])
    await expect(openChat(member).say('5時間の直前', [], [], { at: later(session.ms - 1) })).rejects.toThrow(REACHED)
    await expect(openChat(member).say('5時間たった', spending(20), [], { at: later(session.ms) })).resolves.toBeDefined()
    expect(await counts(member)).toEqual([20, session.limit + 20])
    expect(await percents(member, later(session.ms))).toEqual([1, 30])
  })

  it('1週間の上限もある。5時間がたっても、1週間のほうに達していれば断る', async () => {
    const member = await createTestUser('member')
    await openChat(member).say('こんにちは', spending(week.limit))
    await expect(openChat(member).say('次の日', [], [], { at: later(24 * 60 * 60 * 1000) })).rejects.toThrow('1週間の上限に達しました。4月8日(木) 12:00 に戻ります。')
    await expect(openChat(member).say('1週間後', spending(0), [], { at: later(week.ms) })).resolves.toBeDefined()
  })

  it('同じ端末なら、別のユーザーを作っても上限は引き継がれる', async () => {
    const [first, second] = [await createTestUser('member'), await createTestUser('member')]
    const device = newDevice()
    await openChat(first, { device, address: newAddress() }).say('こんにちは', spending(session.limit))
    await expect(openChat(second, { device, address: newAddress() }).say('別のユーザー', [])).rejects.toThrow(REACHED)
    // 端末も接続元もユーザーも違えば、関係ない
    await expect(openChat(second, { device: newDevice(), address: newAddress() }).say('別の端末', spending(0))).resolves.toBeDefined()
  })

  it('端末の印を消してユーザーを作り直しても、同じ接続元なら2人分で止まる。IPv6 は、同じ回線の別の番号も同じに数える', async () => {
    const block = `2001:db8:0:${(serial++).toString(16)}`
    for (const tail of ['1', 'abcd:1']) await openChat(await createTestUser('member'), { device: newDevice(), address: `${block}::${tail}` }).say('こんにちは', spending(session.limit))
    await expect(openChat(await createTestUser('member'), { device: newDevice(), address: `${block}::2` }).say('3人目', [])).rejects.toThrow(REACHED)
  })

  it('サイト全体の1週間の上限に達したら、だれが頼んでも断る', async () => {
    const [first, second] = [await createTestUser('member'), await createTestUser('member')]
    await openChat(first).say('こんにちは', spending(SITE_WEEK_LIMIT))
    await expect(openChat(second).say('ほかの人', [])).rejects.toThrow('サイト全体の1週間の上限に達しました')
  })

  it('同時にたくさん送られても、受け付けるのは上限までの分だけ', async () => {
    const member = await createTestUser('member')
    await openChat(member).say('こんにちは', spending(session.limit - 20))
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => openChat(member).say('いっせいに', spending(session.limit / 10))))
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    for (const result of results) if (result.status === 'rejected') expect(String(result.reason)).toContain(REACHED)
    // 仮に足した分は、残らない
    expect((await counts(member))[0]).toBe(session.limit - 20 + session.limit / 10)
  })

  it('1つの頼みの中で何度も AI を呼ぶときは、呼ぶたびに確かめる。上限を少し超えるまでは続ける', async () => {
    const [ok, over] = [await createTestUser('member'), await createTestUser('member')]
    const most = session.limit * FINISHING_TIMES
    expect((await openChat(ok).say('調べて', [...looking(most - 20), ...spending(20)])).seen).toHaveLength(2)
    const chat = openChat(over)
    await expect(chat.say('調べて', [...looking(most), ...spending(0)])).rejects.toThrow(REACHED)
    expect(await counts(over)).toEqual([most, most])
    // 調べたところまでは会話に残るので、戻ってから「再試行」で続けられる
    expect(chat.history).toHaveLength(3)
    await expect(chat.send({ type: 'continue' }, [])).rejects.toThrow(REACHED)
    await expect(chat.send({ type: 'continue' }, spending(0), { at: later(session.ms) })).resolves.toBeDefined()
  })

  it('始めた頼みの確認の返事は、上限を少し超えても受け付ける。大きく超えていたら、実行する前に断る', async () => {
    const member = await createTestUser('member')
    const [ok, over] = [openChat(member), openChat(member)]
    const asked = await ok.say('作って', making('AI上限の調整'))
    const waiting = await over.say('作って', making('AI上限の調整2'))
    await openChat(member).say('使い切る', spending(session.limit))
    await expect(openChat(member).say('新しい頼み', [])).rejects.toThrow(REACHED)
    await ok.approve(asked.confirm, spending(session.limit * (FINISHING_TIMES - 1)))
    expect(await prisma.poll.count({ where: { title: 'AI上限の調整' } })).toBe(1)
    await expect(over.approve(waiting.confirm, [])).rejects.toThrow(REACHED)
    expect(await prisma.poll.count({ where: { title: 'AI上限の調整2' } })).toBe(0)
  })

  describe('返事の途中で止まったとき', () => {
    // 読ませた分は 4000、書いた分は 20000（かかった時間からの見積もりより多い）
    const tokens = { input_tokens: 1000, output_tokens: 1000 }
    const COST = 24_000

    it('AI に接続できなかった分は数えない', async () => {
      const member = await createTestUser('member')
      await expect(openChat(member).say('つながらない', [{ during: () => Promise.reject(new Error('接続できない')) }])).rejects.toThrow('接続できない')
      expect(await counts(member)).toEqual([0, 0])
    })

    it('「中止」と、途中の失敗では、そこまでの分を数える。2回目に呼んだところで止めても同じ', async () => {
      for (const aborts of [true, false]) {
        const member = await createTestUser('member')
        const stopping = new AbortController()
        const stopped: Turn = {
          during: (onTokens) => {
            onTokens(tokens)
            if (aborts) stopping.abort()
            throw new Error('止まった')
          },
        }
        await expect(openChat(member).say('止める', [stopped], [], { signal: stopping.signal })).rejects.toThrow('止まった')
        expect(await counts(member)).toEqual([COST, COST])
      }
      const member = await createTestUser('member')
      const stopping = new AbortController()
      const second: Turn = {
        during: (onTokens) => {
          onTokens(tokens)
          stopping.abort()
          throw new Error('止まった')
        },
      }
      await expect(openChat(member).say('調べて', [...looking(20), second], [], { signal: stopping.signal })).rejects.toThrow('止まった')
      expect(await counts(member)).toEqual([COST + 20, COST + 20])
    })

    it('返事が始まる前に「中止」したときは、読ませた分だけ数える（すぐ止めるのを繰り返して、上限を抜けられないように）', async () => {
      const member = await createTestUser('member')
      const stopping = new AbortController()
      const chat = openChat(member)
      const stopped: Turn = {
        during: () => {
          stopping.abort()
          throw new Error('止まった')
        },
      }
      await expect(chat.say('止める', [stopped], [], { signal: stopping.signal })).rejects.toThrow('止まった')
      const cost = inputEstimate(JSON.stringify(chat.history).length)
      expect(await counts(member)).toEqual([cost, cost])
    })
  })

  it('道具を使っている間に「中止」したら、次は AI を呼ばず、数えもしない', async () => {
    const member = await createTestUser('member')
    const stopping = new AbortController()
    // 道具の結果が会話に足されたところ（AI を呼ぶ直前）で止める
    const chat = openChat(member, undefined, (event) => {
      if (event.type === 'history' && event.message.role === 'user' && chat.history.length === 3) stopping.abort()
    })
    await expect(chat.say('調べて', looking(20), [], { signal: stopping.signal })).rejects.toThrow('時間がかかりすぎた')
    expect(await counts(member)).toEqual([20, 20])
  })

  it('仮の分を実際の費用に直せなくても、頼みは続ける', async () => {
    const member = await createTestUser('member')
    await openChat(member).say('はじめ', spending(20))
    const failing = jest.spyOn(prisma, '$executeRaw').mockRejectedValueOnce(new Error('つながらない'))
    const { events } = await openChat(member).say('こんにちは', spending(20))
    expect(failing).toHaveBeenCalledTimes(1)
    failing.mockRestore()
    expect(events.filter(({ type }) => type === 'history')).toHaveLength(2)
    expect((await counts(member))[0]).toBeGreaterThan(40)
  })

  it('返事を待つ間に期間が切り替わっても、新しい期間の量は減らない', async () => {
    const member = await createTestUser('member')
    await openChat(member).say('はじめ', spending(20))
    const during = async () => {
      await openChat(member).say('次の期間', spending(100), [], { at: later(session.ms) })
    }
    await openChat(member).say('切れる直前', [{ text: 'はい', output: 2, during }], [], { at: later(session.ms - 1) })
    expect(await counts(member)).toEqual([100, 20 + 40 + 100])
  })

  it('断ったときも、いまの使用量を画面に伝える', async () => {
    const member = await createTestUser('member')
    await openChat(member).say('使い切る', spending(session.limit))
    const events: AssistantEvent[] = []
    const io = { origin: { device: null, address: 'unknown' }, emit: (event: AssistantEvent) => void events.push(event), defer: () => {}, signal: new AbortController().signal }
    await expect(runAssistant(member, { history: [], request: { type: 'message', text: 'さらに' }, files: [] }, now, io)).rejects.toThrow(REACHED)
    const [last] = events.filter((event) => event.type === 'usage')
    expect(last).toMatchObject({ usage: { bars: [{ percent: 100 }, { percent: 30 }] } })
    // 画面を開いたときの量より新しいと分かるように、いまの時刻が付く（頼みを受けた時刻の now ではない）
    expect(last.type === 'usage' && Math.abs(last.usage.at - Date.now())).toBeLessThan(60_000)
  })
})
