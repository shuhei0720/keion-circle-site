import { NotFoundError } from '@/lib/errors'
import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { joinEventSong, leaveEventSong, listPlayedSongs, listSongsOf } from '../event-songs.service'
import { parseScheduleInput } from '../schedule.logic'
import { findScheduleForEdit, updateSchedule } from '../schedule.repository'
import { createScheduleAsAdmin, getSchedule, updateScheduleAsAdmin } from '../schedule.service'

// 日本時間 2037年6月4日 12:00
const NOW = new Date('2037-06-04T03:00:00.000Z')

let admin: Actor
let member: Actor
let other: Actor
beforeAll(async () => {
  admin = await createTestUser('admin')
  // 名前で見分けるので、2人の名前を変える
  member = { ...(await createTestUser('member')), name: '担当する人' }
  other = { ...(await createTestUser('member')), name: 'もう1人' }
})
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

const songs = (...titles: string[]) => JSON.stringify(titles.map((title) => ({ title, sheetUrl: '', youtubeUrl: '', parts: [] })))
const raw = (date: string, list: string) => ({ kind: 'event', title: '夏のライブ', date, location: '', locationUrl: '', content: '', songs: list })
const newEvent = async (date: string, list = songs('曲A', '曲B')) => (await createScheduleAsAdmin(admin, raw(date, list))).id
const partsOf = async (id: string) => (await getSchedule(member, 'event', id)).songs.map((song) => song.parts.map((part) => `${part.instrument}:${part.player}`))

it('渡したライブの課題曲だけを返す。日時が未定のライブも含み、曲の無いライブは入らない', async () => {
  const [near, undated, other, empty] = [await newEvent('2037-07-01T18:00', songs('曲A')), await newEvent('2037-07-02T18:00', songs('曲B', '曲C')), await newEvent('2037-07-03T18:00'), await newEvent('2037-07-04T18:00', '[]')]
  await prisma.event.update({ where: { id: undated }, data: { date: null } })
  const found = await listSongsOf([near, undated, empty])
  expect([...found].map(([id, list]) => [id, list.map(({ title }) => title)]).sort()).toEqual([[near, ['曲A']], [undated, ['曲B', '曲C']]].sort())
  expect(found.has(other)).toBe(false)
  expect(await listSongsOf([])).toEqual(new Map())
})

describe('課題曲の担当', () => {
  it('メンバーが自分で入れる・外れられる。ほかの人の担当は外せない', async () => {
    const id = await newEvent('2037-07-01T18:00')
    const songB = { index: 1, title: '曲B' }
    await joinEventSong(member, id, songB, 'bass', NOW)
    await joinEventSong(other, id, songB, 'drums', NOW)
    expect(await partsOf(id)).toEqual([[], ['bass:担当する人', 'drums:もう1人']])
    await expect(leaveEventSong(member, id, songB, 'drums', NOW)).rejects.toThrow('この担当は外れています')
    await leaveEventSong(member, id, songB, 'bass', NOW)
    expect(await partsOf(id)).toEqual([[], ['drums:もう1人']])
  })

  it('空いている担当に入って外れると、空きに戻り、ほかの人が入れる。管理者が編集画面を開いている間でも同じ', async () => {
    const id = await newEvent('2037-07-01T18:00', JSON.stringify([{ title: '曲A', sheetUrl: '', youtubeUrl: '', parts: [{ instrument: 'vocal', player: '' }] }]))
    const song = { index: 0, title: '曲A' }
    await joinEventSong(member, id, song, 'vocal', NOW)
    expect(await partsOf(id)).toEqual([['vocal:担当する人']])
    await leaveEventSong(member, id, song, 'vocal', NOW)
    expect(await partsOf(id)).toEqual([['vocal:']])
    await joinEventSong(other, id, song, 'vocal', NOW)
    expect(await partsOf(id)).toEqual([['vocal:もう1人']])
    const opened = await getSchedule(admin, 'event', id)
    await leaveEventSong(other, id, song, 'vocal', NOW)
    const sent = opened.songs.map((row, index) => ({ ...row, opened: { index, total: opened.songs.length, parts: row.parts } }))
    await updateScheduleAsAdmin(admin, id, raw('2037-07-01T18:00', JSON.stringify(sent)), opened.version, NOW)
    expect(await partsOf(id)).toEqual([['vocal:']])
  })

  it('いまの選択肢に無い、以前の楽器の担当も外せる。名前が未設定の人は、入ることも外れることもできない', async () => {
    const parts = [{ instrument: 'guitar', player: '担当する人' }, { instrument: 'bass', player: '名前未設定' }]
    const id = await newEvent('2037-07-01T18:00', JSON.stringify([{ title: '曲A', sheetUrl: '', youtubeUrl: '', parts }]))
    const song = { index: 0, title: '曲A' }
    await leaveEventSong(member, id, song, 'guitar', NOW)
    expect(await partsOf(id)).toEqual([['bass:名前未設定']])
    for (const name of [null, ' ']) {
      await expect(leaveEventSong({ ...member, name }, id, song, 'bass', NOW)).rejects.toThrow('名前が未設定です')
      await expect(joinEventSong({ ...member, name }, id, song, 'drums', NOW)).rejects.toThrow('名前が未設定です')
    }
    expect(await partsOf(id)).toEqual([['bass:名前未設定']])
  })

  it('2人が同時に入っても、両方残る', async () => {
    const id = await newEvent('2037-07-01T18:00')
    const songA = { index: 0, title: '曲A' }
    await Promise.all([joinEventSong(member, id, songA, 'bass', NOW), joinEventSong(other, id, songA, 'vocal', NOW)])
    expect((await partsOf(id))[0].sort()).toEqual(['bass:担当する人', 'vocal:もう1人'])
  })

  it('管理者が編集画面を開いている間に入った・外れた担当は、管理者の保存を断らず、保存で消さない・戻さない', async () => {
    const drums = [{ instrument: 'drums', player: 'もう1人' }]
    const id = await newEvent('2037-07-01T18:00', JSON.stringify([{ title: '曲A', sheetUrl: '', youtubeUrl: '', parts: drums }, { title: '曲B', sheetUrl: '', youtubeUrl: '', parts: [] }]))
    const opened = await getSchedule(admin, 'event', id)
    await joinEventSong(member, id, { index: 0, title: '曲A' }, 'bass', NOW)
    await leaveEventSong(other, id, { index: 0, title: '曲A' }, 'drums', NOW)
    // 編集画面からは、開いたときの担当（opened）が、行ごとに届く
    const sent = opened.songs.map((song, index) => ({ ...song, title: `${song.title}（直した）`, opened: { index, total: opened.songs.length, parts: song.parts } }))
    await updateScheduleAsAdmin(admin, id, raw('2037-07-01T18:00', JSON.stringify(sent)), opened.version, NOW)
    expect((await getSchedule(admin, 'event', id)).songs.map((song) => song.title)).toEqual(['曲A（直した）', '曲B（直した）'])
    expect(await partsOf(id)).toEqual([['bass:担当する人'], []])
  })

  it('開いたときの担当が届かない変更は、その間に担当が変わっていたら断る（入った担当を、消さない）', async () => {
    const id = await newEvent('2037-07-01T18:00')
    const { version } = await getSchedule(admin, 'event', id)
    await joinEventSong(member, id, { index: 0, title: '曲A' }, 'bass', NOW)
    await expect(updateScheduleAsAdmin(admin, id, raw('2037-07-01T18:00', songs('曲A')), version, NOW)).rejects.toThrow('更新')
    expect(await partsOf(id)).toEqual([['bass:担当する人'], []])
    // 読み直せば、保存できる
    await updateScheduleAsAdmin(admin, id, raw('2037-07-01T18:00', songs('曲A')), (await getSchedule(admin, 'event', id)).version, NOW)
    expect(await partsOf(id)).toEqual([[]])
  })

  it('読んでから書くまでの間に担当が変わっていたら、書かない（入ったばかりの担当を、消さない）', async () => {
    const id = await newEvent('2037-07-01T18:00')
    const input = parseScheduleInput(raw('2037-07-01T18:00', songs('曲A', '曲B')))
    const read = (await findScheduleForEdit('event', id))!
    await joinEventSong(member, id, { index: 0, title: '曲A' }, 'bass', NOW)
    expect(await updateSchedule(id, input, read)).toBe(false)
    expect(await partsOf(id)).toEqual([['bass:担当する人'], []])
    // 読み直せば、書ける。課題曲の無いライブも書ける
    expect(await updateSchedule(id, { ...input, songs: [] }, (await findScheduleForEdit('event', id))!)).toBe(true)
    expect(await updateSchedule(id, input, (await findScheduleForEdit('event', id))!)).toBe(true)
    expect(await partsOf(id)).toEqual([[], []])
  })

  it('当日と日時未定のライブには入れる。終わったライブには入れない・外れられない', async () => {
    const song = { index: 0, title: '曲A' }
    // 日本時間 6月4日 の朝に始まったライブは、その日のうちは入れる
    await joinEventSong(member, await newEvent('2037-06-04T09:00'), song, 'bass', NOW)
    const undated = await newEvent('2037-07-01T18:00')
    await prisma.event.update({ where: { id: undated }, data: { date: null } })
    await joinEventSong(member, undated, song, 'bass', NOW)
    const past = await newEvent('2037-06-03T23:00')
    await expect(joinEventSong(member, past, song, 'bass', NOW)).rejects.toThrow('終わったライブ')
    await expect(leaveEventSong(member, past, song, 'bass', NOW)).rejects.toThrow('終わったライブ')
  })

  it('楽器の指定が正しくない・ライブが無いときは断る', async () => {
    const id = await newEvent('2037-07-01T18:00')
    const song = { index: 0, title: '曲A' }
    const join = async (actor: Actor, eventId: string, instrument: unknown) => joinEventSong(actor, eventId, song, instrument, NOW)
    await expect(join(member, id, '')).rejects.toThrow('楽器を選んでください')
    await expect(join(member, id, undefined)).rejects.toThrow('楽器を選んでください')
    await expect(join(member, id, 'あ'.repeat(21))).rejects.toThrow('楽器の名前は20文字以内')
    await expect(join(member, 'no-such-event', 'bass')).rejects.toThrow(NotFoundError)
    expect(await partsOf(id)).toEqual([[], []])
  })

  it('一覧に無い楽器は、書いた名前のまま入る。一覧の楽器を名前で書いたら、一覧の値で入る', async () => {
    const id = await newEvent('2037-07-01T18:00')
    const song = { index: 0, title: '曲A' }
    expect(await joinEventSong(member, id, song, ' 三味線 ', NOW)).toBe('三味線')
    expect(await joinEventSong(member, id, song, 'ベース', NOW)).toBe('bass')
    expect((await partsOf(id))[0]).toEqual(['三味線:担当する人', 'bass:担当する人'])
    // 書き方が違っても、同じ担当には2回入れない
    await expect(joinEventSong(member, id, song, '🎵三味線', NOW)).rejects.toThrow('もう担当に入っています')
    await expect(joinEventSong(member, id, song, 'bass', NOW)).rejects.toThrow('もう担当に入っています')
    await leaveEventSong(member, id, song, '三味線', NOW)
    expect((await partsOf(id))[0]).toEqual(['bass:担当する人'])
  })

  it('楽器が名前で保存されている担当（以前のデータ）でも、同じ楽器の空きに入る。2回は入れず、外れられる', async () => {
    const id = await newEvent('2037-07-01T18:00')
    // 画面からは、この形では保存されない（保存するときにキーへそろえる）。じかに書き込む
    const parts = [{ instrument: 'ドラム', player: '' }, { instrument: 'ベース', player: '担当する人' }]
    await prisma.event.update({ where: { id }, data: { songs: JSON.stringify([{ title: '曲A', sheetUrl: '', youtubeUrl: '', parts }]) } })
    const song = { index: 0, title: '曲A' }
    await joinEventSong(member, id, song, 'drums', NOW)
    expect(await partsOf(id)).toEqual([['drums:担当する人', 'bass:担当する人']])
    await expect(joinEventSong(member, id, song, 'bass', NOW)).rejects.toThrow('もう担当に入っています')
    await leaveEventSong(member, id, song, 'bass', NOW)
    expect(await partsOf(id)).toEqual([['drums:担当する人']])
  })
})

it('演奏した曲には、終わったライブの曲だけが、新しい順に並ぶ', async () => {
  const [older, newer, today] = ['結合の曲・古い', '結合の曲・新しい', '結合の曲・今日']
  await newEvent('2037-05-01T18:00', songs(older, newer))
  await newEvent('2037-06-03T23:00', songs(newer))
  await newEvent('2037-06-04T00:00', songs(today))
  // 日本時間 6月4日 5:00。世界標準時では、まだ3日
  const played = (await listPlayedSongs(new Date('2037-06-03T20:00:00.000Z'))).filter((song) => song.title.startsWith('結合の曲'))
  expect(played.map((song) => [song.title, song.times.length])).toEqual([[newer, 2], [older, 1]])
  expect(played[0].times.map(({ event }) => event.date.toISOString())).toEqual(['2037-06-03T23:00:00.000Z', '2037-05-01T18:00:00.000Z'])
})
