import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { createScheduleAsAdmin, getSchedule } from '@/features/schedule/schedule.service'
import { parseCandidateInput } from '../songs.logic'
import {
  addCandidate,
  addCandidatesFromText,
  addSongPart,
  createSongPollAsAdmin,
  decideSongPoll,
  deleteCandidateAsOwner,
  deleteSongPollAsAdmin,
  getCarryOver,
  getSongPoll,
  listSongPolls,
  notifySongPollCreated,
  notifySongPollDecided,
  removeSongPart,
  reopenSongPoll,
  updateCandidateAsOwner,
  updateSongPollAsAdmin,
  voteSongs,
} from '../songs.service'

// メールの送信だけを代役にする
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send } })) }))

// 日本時間 2037年6月4日 12:00
const NOW = new Date('2037-06-04T03:00:00.000Z')
const song = (title: string, patch = {}) => ({ title, artist: '', youtubeUrl: '', lyricsUrl: '', length: '', note: '', ...patch })

let admin: Actor
let member: Actor
let other: Actor
beforeAll(async () => {
  admin = await createTestUser('admin')
  member = await createTestUser('member')
  other = await createTestUser('member')
})
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

const newPoll = (patch = {}, carryOver = false) => createSongPollAsAdmin(admin, { title: '曲の投票', description: '', deadline: '', eventId: '', ...patch }, { carryOver }, NOW)
const newEvent = async (date = '2037-07-01T18:00', songs = '[]') => (await createScheduleAsAdmin(admin, { kind: 'event', title: '夏のライブ', date, location: '', locationUrl: '', content: '', songs })).id
const pollWith = async (titles: string[], patch = {}) => {
  const id = await newPoll(patch)
  for (const title of titles) await addCandidate(member, id, song(title))
  return { id, ids: Object.fromEntries((await getSongPoll(admin, id)).candidates.map((c) => [c.title, c.id])) as Record<string, string> }
}
const votesOf = async (id: string, user: Actor) =>
  Object.fromEntries((await getSongPoll(user, id)).candidates.flatMap((c) => c.votes.filter((v) => v.user.id === user.id).map((v) => [c.title, v.value])))

describe('投票を作る・直す・消す', () => {
  it('管理者だけができる', async () => {
    const id = await newPoll()
    const raw = { title: 'x', description: '', deadline: '', eventId: '' }
    await expect(decideSongPoll(member, id, { candidateIds: [], eventId: '' }, NOW)).rejects.toThrow(ForbiddenError)
    await expect(createSongPollAsAdmin(member, raw, { carryOver: false }, NOW)).rejects.toThrow(ForbiddenError)
    await expect(updateSongPollAsAdmin(member, id, raw, '', NOW)).rejects.toThrow(ForbiddenError)
    await expect(deleteSongPollAsAdmin(member, id)).rejects.toThrow(ForbiddenError)
    await expect(reopenSongPoll(member, id)).rejects.toThrow(ForbiddenError)
    // 2人が同時に消しても、エラーにならない
    await Promise.all([deleteSongPollAsAdmin(admin, id), deleteSongPollAsAdmin(admin, id)])
    await expect(getSongPoll(member, id)).rejects.toThrow(NotFoundError)
  })

  it('最初から候補を入れられる。上限を超えたら、投票も作らない', async () => {
    const make = (count: number) =>
      createSongPollAsAdmin(
        admin,
        { title: '候補つき', description: '', deadline: '', eventId: '' },
        { carryOver: false, songs: Array.from({ length: count }, (_, i) => parseCandidateInput({ title: `はじめの曲${i}番`, artist: '', youtubeUrl: '', lyricsUrl: '', length: '', note: '' })) },
        NOW
      )
    expect((await getSongPoll(admin, await make(200))).candidates).toHaveLength(200)
    const before = await prisma.songPoll.count()
    await expect(make(201)).rejects.toThrow('候補は200曲までです')
    expect(await prisma.songPoll.count()).toBe(before)
  })

  it('直せる。開いたあとに更新されていたら断る。終わったライブは選べない', async () => {
    const id = await newPoll()
    const { version } = await getSongPoll(admin, id)
    const eventId = await newEvent()
    await updateSongPollAsAdmin(admin, id, { title: '新しい題名', description: '説明', deadline: '2037-06-20', eventId }, version, NOW)
    expect(await getSongPoll(member, id)).toMatchObject({ title: '新しい題名', description: '説明', event: { id: eventId, title: '夏のライブ' } })
    await expect(updateSongPollAsAdmin(admin, id, { title: 'x', description: '', deadline: '', eventId: '' }, version, NOW)).rejects.toThrow('更新されました')
    await expect(newPoll({ eventId: await newEvent('2037-06-03T18:00') })).rejects.toThrow('ライブを選び直してください')
    await expect(newPoll({ eventId: 'nothing' })).rejects.toThrow(ValidationError)
  })

  it('過ぎた日の締切では作れない。直すときは、変えていない締切を残せる', async () => {
    await expect(newPoll({ deadline: '2037-06-03' })).rejects.toThrow('締切に、過ぎた日は選べません')
    // 今日が締切なら作れる
    const id = await newPoll({ deadline: '2037-06-04' })
    // 締切が過ぎたあと
    const later = new Date('2037-06-10T03:00:00.000Z')
    const update = async (title: string, deadline: string) => updateSongPollAsAdmin(admin, id, { title, description: '', deadline, eventId: '' }, (await getSongPoll(admin, id)).version, later)
    await update('題名だけ直す', '2037-06-04')
    expect(await getSongPoll(admin, id)).toMatchObject({ title: '題名だけ直す', deadline: new Date('2037-06-04T23:59:00.000Z') })
    await expect(update('過ぎた日に変える', '2037-06-09')).rejects.toThrow('締切に、過ぎた日は選べません')
    await update('先の日に変える', '2037-06-20')
    expect((await getSongPoll(admin, id)).deadline).toEqual(new Date('2037-06-20T23:59:00.000Z'))
  })

  it('ライブが消されても、投票は残る', async () => {
    const eventId = await newEvent()
    const id = await newPoll({ eventId })
    await prisma.event.delete({ where: { id: eventId } })
    expect((await getSongPoll(admin, id)).event).toBeNull()
  })
})

describe('候補', () => {
  it('メンバーが出せる。同じ曲は2回出せない', async () => {
    const id = await newPoll()
    await addCandidate(member, id, song('ロキ', { artist: 'みきとP', youtubeUrl: 'https://youtu.be/a', length: '4:00' }))
    await expect(addCandidate(other, id, song('ロキ'))).rejects.toThrow('「ロキ」はもう候補にあります')
    // 同時に出しても、1つになる
    const both = await Promise.allSettled([addCandidate(member, id, song('Ray')), addCandidate(other, id, song('RAY'))])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    const { candidates } = await getSongPoll(member, id)
    expect(candidates).toHaveLength(2)
    expect(candidates[0]).toMatchObject({ title: 'ロキ', artist: 'みきとP', seconds: 240, createdBy: { id: member.id } })
  })

  it('まとめて出すと、もうある曲をとばし、書いた順に並ぶ', async () => {
    const { id } = await pollWith(['BURN'])
    expect(await addCandidatesFromText(other, id, 'ロビンソン\tスピッツ\nburn\nHANABI\nロビンソン\nSubtitle')).toMatchObject({ added: 3, skipped: 2 })
    expect((await getSongPoll(member, id)).candidates.map((c) => c.title)).toEqual(['BURN', 'ロビンソン', 'HANABI', 'Subtitle'])
    await expect(addCandidatesFromText(other, id, '\n\n')).rejects.toThrow('曲名が見つかりません')
    await expect(addCandidatesFromText(other, id, Array.from({ length: 198 }, (_, i) => `曲${i}番`).join('\n'))).rejects.toThrow('候補は200曲までです')
  })

  it('直す・消すは、出した人と管理者だけ', async () => {
    const { id, ids } = await pollWith(['ロキ', 'Ray', 'BURN'])
    await expect(updateCandidateAsOwner(other, id, ids['ロキ'], song('x'))).rejects.toThrow(ForbiddenError)
    await expect(deleteCandidateAsOwner(other, id, ids['ロキ'])).rejects.toThrow(ForbiddenError)
    await updateCandidateAsOwner(member, id, ids['ロキ'], song('ロキ', { note: 'やりたい' }))
    await expect(updateCandidateAsOwner(member, id, ids['ロキ'], song('ray'))).rejects.toThrow('もう候補にあります')
    await deleteCandidateAsOwner(admin, id, ids.Ray)
    await deleteCandidateAsOwner(member, id, ids.BURN)
    expect((await getSongPoll(member, id)).candidates).toMatchObject([{ title: 'ロキ', note: 'やりたい' }])
    await expect(deleteCandidateAsOwner(member, id, ids.Ray)).rejects.toThrow('この候補は消されました')
    // ほかの投票の候補は、触れない
    await expect(deleteCandidateAsOwner(admin, await newPoll(), ids['ロキ'])).rejects.toThrow(NotFoundError)
  })

  it('ほかの人の票か担当が入った候補は、別の曲に変えられない。管理者は変えられる', async () => {
    const { id, ids } = await pollWith(['ロキ', 'Ray', 'BURN'])
    // 自分の票と担当だけなら、変えられる
    await voteSongs(member, id, { [ids.BURN]: 'best', [ids['ロキ']]: 'good' })
    await addSongPart(member, id, ids.BURN, { instrument: 'bass', player: member.name })
    await updateCandidateAsOwner(member, id, ids.BURN, song('HANABI'))

    await voteSongs(other, id, { [ids['ロキ']]: 'best' })
    await addSongPart(other, id, ids.Ray, { instrument: 'drums', player: other.name })
    for (const title of ['ロキ', 'Ray']) await expect(updateCandidateAsOwner(member, id, ids[title], song('別の曲'))).rejects.toThrow('ほかの人の票か担当が入っています')
    await updateCandidateAsOwner(member, id, ids['ロキ'], song('ロキ', { artist: 'みきとP', youtubeUrl: 'https://youtu.be/a' }))
    await expect(updateCandidateAsOwner(member, id, ids['ロキ'], song('ロキ', { artist: '別の人' }))).rejects.toThrow('管理者に頼んでください')
    await updateCandidateAsOwner(admin, id, ids.Ray, song('Ray!'))
    expect((await getSongPoll(member, id)).candidates.map((c) => c.title)).toEqual(['ロキ', 'Ray!', 'HANABI'])
  })
})

describe('投票する', () => {
  it('2つの画面で別の候補に入れたら、どちらの票も残る', async () => {
    const { id, ids } = await pollWith(['a', 'b'])
    const opened = { [ids.a]: 'none', [ids.b]: 'none' }
    await voteSongs(member, id, { ...opened, [ids.a]: 'best' }, opened)
    await voteSongs(member, id, { ...opened, [ids.b]: 'good' }, opened)
    expect(await votesOf(id, member)).toEqual({ a: 'best', b: 'good' })
  })

  it('締切を過ぎても、決まるまでは候補も票も入れられる', async () => {
    const { id, ids } = await pollWith(['a'], { deadline: '2037-06-04' })
    // 過ぎた日の締切では作れないので、作ったあとに、締切が過ぎた形にする
    await prisma.songPoll.update({ where: { id }, data: { deadline: new Date('2037-06-01T23:59:00.000Z') } })
    await voteSongs(member, id, { [ids.a]: 'best' })
    await addCandidate(other, id, song('b'))
    expect((await getSongPoll(member, id)).candidates.map((c) => c.votes.length)).toEqual([1, 0])
  })

  it('入れ直すと置き換わる。画面に無かった候補の票は残り、消えた候補はとばす', async () => {
    const { id, ids } = await pollWith(['a', 'b', 'c'])
    await voteSongs(member, id, { [ids.a]: 'best', [ids.b]: 'good' })
    await voteSongs(other, id, { [ids.a]: 'fair' })
    await voteSongs(member, id, { [ids.a]: 'none', [ids.c]: 'fair', deleted: 'best' })
    expect(await votesOf(id, member)).toEqual({ b: 'good', c: 'fair' })
    expect(await votesOf(id, other)).toEqual({ a: 'fair' })
    expect((await listSongPolls(member)).find((p) => p.id === id)).toMatchObject({ candidateCount: 3, voterCount: 2, votedByViewer: true })
    expect((await listSongPolls(admin)).find((p) => p.id === id)).toMatchObject({ votedByViewer: false })
  })

  it('持ち票を超えたら、1票も変えない。別の画面から同時に送っても、超えない', async () => {
    const { id, ids } = await pollWith(['a', 'b', 'c', 'd'])
    await voteSongs(member, id, { [ids.a]: 'best' })
    await expect(voteSongs(member, id, { [ids.b]: 'best', [ids.c]: 'best' })).rejects.toThrow('◎は2票まで（いま3票）')
    expect(await votesOf(id, member)).toEqual({ a: 'best' })
    await Promise.allSettled(['b', 'c', 'd'].map((title) => voteSongs(member, id, { [ids[title]]: 'best' })))
    expect(Object.keys(await votesOf(id, member))).toHaveLength(2)
  })
})

describe('担当', () => {
  it('だれでも入れる。ほかの人の名前でも入れられる。外せるのは、入れた人と管理者', async () => {
    const { id, ids } = await pollWith(['a'])
    await addSongPart(member, id, ids.a, { instrument: 'bass', player: member.name })
    await addSongPart(member, id, ids.a, { instrument: 'lead_guitar', player: 'ゲスト' })
    await expect(addSongPart(other, id, ids.a, { instrument: 'lead_guitar', player: ' ゲスト ' })).rejects.toThrow('もう担当に入っています')
    await expect(addSongPart(other, id, ids.a, { instrument: '', player: 'x' })).rejects.toThrow('楽器を選んでください')
    await expect(addSongPart(other, id, ids.a, { instrument: 'あ'.repeat(21), player: 'x' })).rejects.toThrow('楽器の名前は20文字以内')
    // 一覧に無い楽器は、書いた名前のまま入る。一覧の楽器を名前で書いたら、一覧の値で入る
    await addSongPart(other, id, ids.a, { instrument: ' タンバリン ', player: 'ゲスト' })
    await expect(addSongPart(other, id, ids.a, { instrument: '🎵タンバリン', player: 'ゲスト' })).rejects.toThrow('もう担当に入っています')
    await expect(addSongPart(other, id, ids.a, { instrument: 'リードギター', player: 'ゲスト' })).rejects.toThrow('もう担当に入っています')
    await expect(addSongPart(other, id, ids.a, { instrument: 'bass', player: ' ' })).rejects.toThrow('名前を入力してください')
    const [bass, guitar] = (await getSongPoll(member, id)).candidates[0].parts
    await expect(removeSongPart(other, id, bass.id)).rejects.toThrow(ForbiddenError)
    await removeSongPart(member, id, bass.id)
    await removeSongPart(admin, id, guitar.id)
    expect((await getSongPoll(member, id)).candidates[0].parts.map((part) => `${part.instrument}:${part.player}`)).toEqual(['タンバリン:ゲスト'])
  })
})

describe('決める', () => {
  it('決まった曲は、一覧でも、点の多い順に並ぶ（個別ページの「N曲に決定」と同じ並び）', async () => {
    const { id, ids } = await pollWith(['a', 'b', 'c'])
    await voteSongs(member, id, { [ids.c]: 'best', [ids.b]: 'good' })
    await decideSongPoll(admin, id, { candidateIds: [ids.a, ids.b, ids.c], eventId: '' }, NOW)
    expect((await listSongPolls(member)).find((p) => p.id === id)?.chosenTitles).toEqual(['c', 'b', 'a'])
  })

  it('選んだ曲が、ライブの課題曲のうしろに、動画と担当ごと入る。同じ題名の曲はとばす', async () => {
    const eventId = await newEvent('2037-07-01T18:00', JSON.stringify([{ title: 'もとからの曲', sheetUrl: '', youtubeUrl: '', parts: [] }, { title: 'b', sheetUrl: '', youtubeUrl: '', parts: [] }]))
    const { id, ids } = await pollWith(['a', 'b', 'c'], { eventId })
    await updateCandidateAsOwner(member, id, ids.a, song('a', { artist: 'バンド', youtubeUrl: 'https://youtu.be/a' }))
    await addSongPart(member, id, ids.a, { instrument: 'drums', player: '太郎' })
    // 2回同時に押しても、1回だけ
    const results = await Promise.allSettled([1, 2].map(() => decideSongPoll(admin, id, { candidateIds: [ids.a, ids.b, ids.a], eventId }, NOW)))
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect((await getSchedule(member, 'event', eventId)).songs).toEqual([
      { title: 'もとからの曲', sheetUrl: '', youtubeUrl: '', parts: [] },
      { title: 'b', sheetUrl: '', youtubeUrl: '', parts: [] },
      { title: 'a（バンド）', sheetUrl: '', youtubeUrl: 'https://youtu.be/a', parts: [{ instrument: 'drums', player: '太郎' }] },
    ])
    expect((await listSongPolls(member)).find((p) => p.id === id)).toMatchObject({ status: 'decided', chosenTitles: ['a（バンド）', 'b'] })
    // 決まったあとは、何も変えられない
    for (const change of [
      () => voteSongs(member, id, { [ids.c]: 'best' }),
      () => addCandidate(member, id, song('d')),
      () => deleteCandidateAsOwner(member, id, ids.c),
      () => addSongPart(member, id, ids.c, { instrument: 'bass', player: 'x' }),
    ])
      await expect(change()).rejects.toThrow('この投票は終わりました')
  })

  it('ライブを選ばなくても決められる。再開して、選び直せる', async () => {
    const { id, ids } = await pollWith(['a', 'b'])
    await expect(decideSongPoll(admin, id, { candidateIds: [], eventId: '' }, NOW)).rejects.toThrow('曲を選んでください')
    await expect(decideSongPoll(admin, id, { candidateIds: [ids.a, 'deleted'], eventId: '' }, NOW)).rejects.toThrow('この候補は消されました')
    expect(await decideSongPoll(admin, id, { candidateIds: [ids.a], eventId: '' }, NOW)).toEqual({ eventId: null })
    await reopenSongPoll(admin, id)
    expect((await getSongPoll(admin, id)).candidates.map((c) => c.chosen)).toEqual([false, false])
    await expect(reopenSongPoll(admin, id)).rejects.toThrow('決定した投票だけ再開できます')
    await decideSongPoll(admin, id, { candidateIds: [ids.b], eventId: '' }, NOW)
    expect((await getSongPoll(admin, id)).candidates.map((c) => c.chosen)).toEqual([false, true])
  })

  it('再開しても、ライブに入れた課題曲は残る。決め直したときに、同じ曲は二重に入らない', async () => {
    const eventId = await newEvent()
    const { id, ids } = await pollWith(['a', 'b'], { eventId })
    const titles = async () => (await getSchedule(member, 'event', eventId)).songs.map((s) => s.title)
    await decideSongPoll(admin, id, { candidateIds: [ids.a], eventId }, NOW)
    await reopenSongPoll(admin, id)
    expect(await titles()).toEqual(['a'])
    expect((await getSongPoll(admin, id)).event?.id).toBe(eventId)
    // 決め直すまでに足した担当・動画・アーティストも入る
    await addSongPart(member, id, ids.a, { instrument: 'bass', player: '太郎' })
    await updateCandidateAsOwner(member, id, ids.a, song('a', { artist: 'バンド', youtubeUrl: 'https://youtu.be/a' }))
    await decideSongPoll(admin, id, { candidateIds: [ids.a, ids.b], eventId }, NOW)
    expect(await titles()).toEqual(['a（バンド）', 'b'])
    expect((await getSchedule(member, 'event', eventId)).songs[0]).toMatchObject({ youtubeUrl: 'https://youtu.be/a', parts: [{ instrument: 'bass', player: '太郎' }] })
  })

  it('次に作るとき、選ばれなかった候補を引き継げる。票と担当は引き継がない', async () => {
    const { id, ids } = await pollWith(['選ばれる', '選ばれない1', '選ばれない2'])
    await voteSongs(member, id, { [ids['選ばれない1']]: 'best' })
    await addSongPart(member, id, ids['選ばれない1'], { instrument: 'bass', player: '太郎' })
    await decideSongPoll(admin, id, { candidateIds: [ids['選ばれる']], eventId: '' }, NOW)
    expect((await getCarryOver(admin))?.candidates.map((c) => c.title)).toEqual(['選ばれない1', '選ばれない2'])
    const { candidates } = await getSongPoll(admin, await newPoll({}, true))
    expect(candidates).toMatchObject([
      { title: '選ばれない1', createdBy: { id: member.id }, votes: [], parts: [] },
      { title: '選ばれない2', createdBy: { id: member.id }, votes: [], parts: [] },
    ])
    expect((await getSongPoll(admin, await newPoll())).candidates).toEqual([])
  })
})

describe('お知らせメール', () => {
  let savedKey: string | undefined
  beforeEach(() => {
    savedKey = process.env.RESEND_API_KEY
    process.env.RESEND_API_KEY = 're_integration_mocked'
    send.mockReset().mockResolvedValue({ data: [], error: null })
  })
  afterEach(() => {
    if (savedKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = savedKey
  })
  const mails = () => send.mock.calls.flatMap(([batch]) => batch as { to: string; subject: string; text: string }[])

  it('作ったときと決めたときに、お知らせを受け取る人へ送る。操作した本人と、受け取らない人には送らない', async () => {
    const sender = await createTestUser('admin', { emailNotifications: true })
    const [receiver, silent] = [await createTestUser('member', { emailNotifications: true }), await createTestUser('member')]
    const eventId = await newEvent()
    const { id, ids } = await pollWith(['選ばれる曲', '選ばれない曲', 'あとから出た人気の曲'], { title: 'メールの投票', deadline: '2037-06-20', eventId })
    await voteSongs(member, id, { [ids['あとから出た人気の曲']]: 'best' })

    await notifySongPollCreated(sender.id, id)
    // まだ決まっていないので、決まったお知らせは出ない
    await notifySongPollDecided(sender.id, id)
    const created = mails()
    expect(created.map((mail) => mail.to)).toContain(receiver.email)
    for (const user of [sender, silent]) expect(created.map((mail) => mail.to)).not.toContain(user.email)
    expect(new Set(created.map((mail) => mail.subject))).toEqual(new Set(['【BOLD軽音】「メールの投票」の候補と投票のお願い']))
    expect(created[0].text).toContain('締切: 6月20日')
    expect(created[0].text).toContain(`/songs/${id}`)

    send.mockClear()
    await decideSongPoll(admin, id, { candidateIds: [ids['選ばれる曲'], ids['あとから出た人気の曲']], eventId }, NOW)
    await notifySongPollCreated(sender.id, id)
    expect(send).not.toHaveBeenCalled()
    await notifySongPollDecided(sender.id, id)
    const decided = mails().find((mail) => mail.to === receiver.email)!
    expect(decided.subject).toBe('【BOLD軽音】「メールの投票」の曲が決まりました')
    expect(decided.text).toContain('「夏のライブ」で演奏する曲が決まりました。')
    // 画面と同じで、点の多い順に並ぶ
    expect(decided.text).toContain('・あとから出た人気の曲\n・選ばれる曲')
    expect(decided.text).not.toContain('選ばれない曲')
    expect(decided.text).toContain(`/events/${eventId}`)
  })
})
