// 動画に付けた曲の保存・知らせ・演奏のページを、DB をまたいで確かめる。
import { randomBytes } from 'node:crypto'
import { ForbiddenError, UpdatedSinceOpenedError, ValidationError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { createScheduleAsAdmin } from '@/features/schedule/schedule.service'
import { notifyPostPublished, notifySongsAdded } from '../post-notices.service'
import { getSongChoices, listPerformances, listPostSongs, listVideoTitles, renameVideoSongs, savePostSongs } from '../post-songs.service'
import { replacePostVideos } from '../posts.repository'
import { getPost } from '../posts.service'

// メールの送信だけを代役にする
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send } })) }))

const NOW = new Date('2037-06-04T03:00:00.000Z')
const VIDEO = 'https://youtu.be/aaaaaaaaaaa'
const OTHER_VIDEO = 'https://youtu.be/bbbbbbbbbbb'

let admin: Actor & { email: string }
let member: Actor & { email: string }
let quiet: Actor & { email: string }
beforeAll(async () => {
  const name = () => `弾く人 ${randomBytes(4).toString('hex')}`
  admin = await createTestUser('admin', { name: name(), emailNotifications: true })
  member = await createTestUser('member', { name: name(), emailNotifications: true })
  quiet = await createTestUser('member', { name: name(), emailNotifications: true })
})
beforeEach(() => {
  process.env.RESEND_API_KEY = 'test'
  send.mockReset().mockImplementation(async (mails: unknown[]) => ({ data: { data: mails.map(() => ({ id: 'x' })) }, error: null }))
})
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

const song = (title: string, ...players: (Actor | string)[]) => ({ title, sheetUrl: '', youtubeUrl: '', parts: players.map((player) => ({ instrument: 'bass', player: typeof player === 'string' ? player : player.name! })) })
const newSchedule = async (kind: string, date: string, songs: object[] = []) =>
  (await createScheduleAsAdmin(admin, { kind, title: `${kind} ${date}`, date, location: '', locationUrl: '', content: '', songs: JSON.stringify(songs) })).id
const newPost = async (data: { eventId?: string; activityScheduleId?: string; status?: string; images?: string[] } = {}) =>
  (await prisma.post.create({ data: { title: '夏の報告', content: '本文', status: 'published', userId: admin.id, youtubeUrls: [VIDEO], createdAt: NOW, ...data }, select: { id: true } })).id
const at = (start: number, title: string, videoUrl = VIDEO) => ({ videoUrl, title, start })
const save = (postId: string, songs: unknown, base: unknown = []) => savePostSongs(admin, postId, { songs, base })
const songsOf = async (id: string) => (await listPostSongs(await getPost(admin, id))).map(({ title, start }) => [title, start])
const mails = () => (send.mock.calls.flat(2) as { to: string; subject: string; text: string }[]).filter(({ to }) => [admin.email, member.email, quiet.email].includes(String(to)))

describe('動画に曲を付ける', () => {
  it('管理者だけができる。まとめて入れ替わり、読み直しても残る', async () => {
    const id = await newPost({ eventId: await newSchedule('event', '2037-05-01T18:00', [song('曲A'), song('曲B')]) })
    await expect(savePostSongs(member, id, { songs: [], base: [] })).rejects.toThrow(ForbiddenError)
    await expect(getSongChoices(member, await getPost(member, id))).rejects.toThrow(ForbiddenError)
    expect(await save(id, [at(270, '曲B'), at(5, '曲A')])).toEqual({ added: ['曲A', '曲B'] })
    expect(await songsOf(id)).toEqual([['曲A', 5], ['曲B', 270]])
    expect(await save(id, [at(280, '曲B')], [at(5, '曲A'), at(270, '曲B')])).toEqual({ added: [] })
    expect(await songsOf(id)).toEqual([['曲B', 280]])
  })

  it('画面を開いたあとに、ほかの人が変えていたら、上書きしない', async () => {
    const id = await newPost({ eventId: await newSchedule('event', '2037-05-01T18:00', [song('曲A')]) })
    await save(id, [at(5, '曲A')])
    await expect(save(id, [at(9, '曲A')])).rejects.toThrow(UpdatedSinceOpenedError)
    expect(await songsOf(id)).toEqual([['曲A', 5]])
    // 同時に来た保存は、片方だけが通る
    const results = await Promise.allSettled([10, 20].map((start) => save(id, [at(start, '曲A')], [at(5, '曲A')])))
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('選べるのは、もとのライブの課題曲。練習の報告では、次のライブの課題曲', async () => {
    const next = await newSchedule('event', '2037-06-20T18:00', [song('次の曲'), song('次の曲')])
    await newSchedule('event', '2037-07-20T18:00', [song('その次の曲')])
    const practice = await newSchedule('activity', '2037-06-01T13:00')
    const choices = async (over: object) => getSongChoices(admin, await getPost(admin, await newPost(over)))
    expect(await choices({ activityScheduleId: practice })).toEqual({ eventId: next, eventTitle: 'event 2037-06-20T18:00', eventDate: new Date('2037-06-20T18:00:00Z'), titles: ['次の曲'] })
    expect((await choices({}))?.eventId).toBe(next)
    // 課題曲を入れていないライブの報告に、別のライブの曲を出さない
    expect(await choices({ eventId: await newSchedule('event', '2037-06-10T18:00') })).toBeNull()
  })

  it('課題曲から消えた曲も、付いたまま残せる。報告に無い動画には付けられない', async () => {
    const event = await newSchedule('event', '2037-05-01T18:00', [song('曲A'), song('曲B')])
    const id = await newPost({ eventId: event })
    await save(id, [at(5, '曲A')])
    await prisma.event.update({ where: { id: event }, data: { songs: JSON.stringify([song('曲B')]) } })
    await save(id, [at(5, '曲A'), at(90, '曲B')], [at(5, '曲A')])
    expect(await songsOf(id)).toEqual([['曲A', 5], ['曲B', 90]])
    await expect(save(id, [at(5, '曲B', OTHER_VIDEO)], [at(5, '曲A'), at(90, '曲B')])).rejects.toThrow(ValidationError)
  })

  it('課題曲の題名を直すと、そのライブの動画に付いた曲だけが直る', async () => {
    const [event, other] = [await newSchedule('event', '2037-05-01T18:00', [song('曲A'), song('曲B')]), await newSchedule('event', '2037-12-01T18:00', [song('曲A')])]
    const [id, otherId] = [await newPost({ eventId: event }), await newPost({ eventId: other })]
    await save(id, [at(5, '曲A'), at(90, '曲B')])
    await save(otherId, [at(5, '曲A')])
    expect((await listVideoTitles(event)).sort()).toEqual(['曲A', '曲B'])
    await expect(renameVideoSongs(member, event, [{ from: '曲A', to: '曲エー' }])).rejects.toThrow(ForbiddenError)
    await renameVideoSongs(admin, event, [{ from: '曲A', to: '曲エー' }])
    expect(await songsOf(id)).toEqual([['曲エー', 5], ['曲B', 90]])
    expect(await songsOf(otherId)).toEqual([['曲A', 5]])
  })

  it('消えたライブの曲を直しても、別のライブの曲にならない', async () => {
    const event = await newSchedule('event', '2037-05-01T18:00', [song('曲A')])
    const id = await newPost({ eventId: event })
    await save(id, [at(5, '曲A')])
    await prisma.event.delete({ where: { id: event } })
    await newSchedule('event', '2037-06-05T18:00', [song('曲A')])
    await save(id, [at(9, '曲A')], [at(5, '曲A')])
    expect(await prisma.postSong.findMany({ where: { postId: id }, select: { startSeconds: true, eventId: true } })).toEqual([{ startSeconds: 9, eventId: null }])
  })

  it('動画を入れ替えると、曲も新しい動画に付いてくる。外した動画の曲は出ない', async () => {
    const id = await newPost({ eventId: await newSchedule('event', '2037-05-01T18:00', [song('曲A')]) })
    await save(id, [at(5, '曲A')])
    const post = async () => ({ id, updatedAt: (await prisma.post.findUniqueOrThrow({ where: { id } })).updatedAt })
    expect(await replacePostVideos({ id, updatedAt: new Date(0) }, { videoUrls: [], youtubeUrls: [OTHER_VIDEO] }, new Map([[VIDEO, OTHER_VIDEO]]))).toBe(false)
    expect(await songsOf(id)).toEqual([['曲A', 5]])
    expect(await replacePostVideos(await post(), { videoUrls: [], youtubeUrls: [OTHER_VIDEO] }, new Map([[VIDEO, OTHER_VIDEO]]))).toBe(true)
    expect(await listPostSongs(await getPost(admin, id))).toEqual([at(5, '曲A', OTHER_VIDEO)])
    expect(await replacePostVideos(await post(), { videoUrls: [], youtubeUrls: [VIDEO] }, new Map())).toBe(true)
    expect(await songsOf(id)).toEqual([])
    // 見えていない曲は、比べる相手に入れない（保存できなくなるため）
    await save(id, [at(7, '曲A')])
    expect(await songsOf(id)).toEqual([['曲A', 7]])
  })
})

describe('弾いた人への知らせ', () => {
  it('新しく曲が付いたら、弾いた人だけに届く。付けた本人と、下書きの間は届かない', async () => {
    const id = await newPost({ eventId: await newSchedule('event', '2037-05-01T18:00', [song('曲A', member, admin), song('曲B', member), song('曲C', quiet)]) })
    await save(id, [at(5, '曲A'), at(90, '曲B'), at(180, '曲C')])
    await notifySongsAdded(admin.id, id, ['曲A', '曲B'], NOW)
    expect(mails().map(({ to, subject }) => [to, subject])).toEqual([[member.email, '【BOLD軽音】弾いた曲の動画が上がりました']])
    expect(mails()[0].text).toContain('弾いた曲の動画: 「曲A」「曲B」')
    send.mockClear()
    // 外して付け直しても、2回は届かない
    await notifySongsAdded(admin.id, id, ['曲A'], NOW)
    await notifySongsAdded(admin.id, id, [], NOW)
    await prisma.post.update({ where: { id }, data: { status: 'draft' } })
    await notifySongsAdded(admin.id, id, ['曲C'], NOW)
    expect(mails()).toEqual([])
  })

  it('同じ題名の曲が2つあれば、両方の人に届く', async () => {
    const id = await newPost({ eventId: await newSchedule('event', '2037-05-01T18:00', [song('曲A', member), song('曲A', quiet)]) })
    await save(id, [at(5, '曲A')])
    await notifySongsAdded(admin.id, id, ['曲A'], NOW)
    expect(mails().map(({ to }) => to).sort()).toEqual([member.email, quiet.email].sort())
  })

  it('担当が名字だけでも、その名字の人が1人なら届き、演奏のページにも出る。2人いれば、どちらにも届かない', async () => {
    const [only, shared] = [randomBytes(3).toString('hex'), randomBytes(3).toString('hex')]
    const [solo, first, second] = [`${only} 空`, `${shared} 陸`, `${shared} 海`]
    const join = (name: string) => createTestUser('member', { name, emailNotifications: true })
    const people = [await join(solo), await join(first), await join(second)]
    const eventId = await newSchedule('event', '2037-05-01T18:00', [song('曲A', only), song('曲B', shared)])
    const id = await newPost({ eventId })
    await save(id, [at(5, '曲A'), at(90, '曲B')])
    await notifySongsAdded(admin.id, id, ['曲A', '曲B'], NOW)
    const sent = (send.mock.calls.flat(2) as { to: string; text: string }[]).filter(({ to }) => people.some(({ email }) => email === String(to)))
    expect(sent.map(({ to }) => to)).toEqual([people[0].email])
    expect(sent[0].text).toContain('弾いた曲の動画: 「曲A」')
    const titlesOf = async (name: string) => (await listPerformances(name, NOW)).filter(({ event }) => event.id === eventId).flatMap(({ videos }) => videos.flatMap(({ songs }) => songs.map(({ title }) => title)))
    expect(await titlesOf(solo)).toEqual(['曲A'])
    for (const name of [first, second]) expect(await titlesOf(name)).toEqual([])
    // だれにも届かなかった曲は、担当をフルネームに直して付け直すと届く
    send.mockClear()
    await prisma.event.update({ where: { id: eventId }, data: { songs: JSON.stringify([song('曲A', only), song('曲B', first)]) } })
    await notifySongsAdded(admin.id, id, ['曲A', '曲B'], NOW)
    expect((send.mock.calls.flat(2) as { to: string }[]).filter(({ to }) => people.some(({ email }) => email === String(to))).map(({ to }) => to)).toEqual([people[1].email])
  })

  it('担当が空のうちに付けた曲も、担当を入れてから付け直すと届く', async () => {
    const eventId = await newSchedule('event', '2037-05-01T18:00', [song('曲A')])
    const id = await newPost({ eventId })
    await save(id, [at(5, '曲A')])
    await notifySongsAdded(admin.id, id, ['曲A'], NOW)
    expect(mails()).toEqual([])
    await prisma.event.update({ where: { id: eventId }, data: { songs: JSON.stringify([song('曲A', member)]) } })
    await notifySongsAdded(admin.id, id, ['曲A'], NOW)
    expect(mails().map(({ to }) => to)).toEqual([member.email])
  })

  it('報告を公開したときの知らせは、弾いた人にだけ、弾いた曲の1行が付く', async () => {
    const eventId = await newSchedule('event', '2037-05-01T18:00', [song('曲A', member), song('曲B', quiet)])
    const id = await newPost({ eventId })
    await save(id, [at(5, '曲A')])
    // 報告から外した動画の曲は、書かない
    await prisma.postSong.create({ data: { postId: id, eventId, title: '曲B', videoUrl: OTHER_VIDEO, startSeconds: 5 } })
    await notifyPostPublished(admin.id, id, NOW)
    const textOf = (email: string) => mails().find(({ to }) => to === email)?.text
    expect(textOf(member.email)).toContain('弾いた曲の動画: 「曲A」')
    expect(textOf(quiet.email)).toContain('活動報告を公開しました')
    expect(textOf(quiet.email)).not.toContain('弾いた曲の動画')
  })
})

describe('演奏のページ', () => {
  it('担当した曲と動画と写真を、新しいライブから並べる。下書きの動画と、これからのライブは出さない', async () => {
    const player = await createTestUser('member', { name: `並べる人 ${randomBytes(4).toString('hex')}` })
    const [old, last, next, soon] = [
      await newSchedule('event', '2037-01-01T18:00', [song('曲A', player)]),
      await newSchedule('event', '2037-05-01T18:00', [song('曲B', player), song('曲C', member)]),
      await newSchedule('event', '2037-08-01T18:00', [song('曲D', player)]),
      await newSchedule('event', '2037-07-01T18:00', [song('曲E', player)]),
    ]
    const report = await newPost({ eventId: last, images: ['https://example.com/a.jpg'] })
    await save(report, [at(5, '曲C'), at(90, '曲B')])
    await save(await newPost({ eventId: old, status: 'draft' }), [at(5, '曲A')])
    // これからのライブでも、練習の動画があれば出す
    const practice = await newPost({ activityScheduleId: await newSchedule('activity', '2037-06-25T13:00') })
    await save(practice, [at(30, '曲E')])
    // 報告から外した動画の曲も、出さない
    await prisma.postSong.create({ data: { postId: report, eventId: old, title: '曲A', videoUrl: OTHER_VIDEO, startSeconds: 5 } })
    const shown = await listPerformances(player.name, NOW)
    expect(shown.map(({ event, videos, others, report: from }) => [event.id, videos.map(({ post, songs }) => [post.id, songs]), others, from?.images ?? null])).toEqual([
      [soon, [[practice, [{ title: '曲E', instruments: ['ベース'], start: 30 }]]], [], null],
      [last, [[report, [{ title: '曲B', instruments: ['ベース'], start: 90 }]]], [], ['https://example.com/a.jpg']],
      [old, [], [{ title: '曲A', instruments: ['ベース'] }], null],
    ])
    expect(shown.map(({ event }) => event.id)).not.toContain(next)
    for (const name of [null, ' ']) expect(await listPerformances(name, NOW)).toEqual([])
  })

  it('ライブの報告の動画を先に出す。練習の報告は、あとから書いたものでも後ろ', async () => {
    const player = await createTestUser('member', { name: `並ぶ人 ${randomBytes(4).toString('hex')}` })
    const eventId = await newSchedule('event', '2037-05-01T18:00', [song('曲A', player)])
    const report = await newPost({ eventId })
    await save(report, [at(5, '曲A')])
    const practice = await newPost({ activityScheduleId: await newSchedule('activity', '2037-04-20T13:00') })
    await prisma.post.update({ where: { id: practice }, data: { createdAt: new Date(NOW.getTime() + 60_000) } })
    await prisma.postSong.create({ data: { postId: practice, eventId, title: '曲A', videoUrl: VIDEO, startSeconds: 30 } })
    const [shown] = await listPerformances(player.name, NOW)
    expect(shown.videos.map(({ post, songs }) => [post.id, songs.map(({ start }) => start)])).toEqual([[report, [5]], [practice, [30]]])
    expect(shown.report?.id).toBe(report)
  })
})
