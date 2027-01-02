import type { Actor } from '@/lib/session'
import { joinEventSong, leaveEventSong } from '@/features/schedule/event-songs.service'
import { createScheduleAsAdmin, getSchedule } from '@/features/schedule/schedule.service'
import { addCandidatesFromText, addSongPart, createSongPollAsAdmin, decideSongPoll, getSongPoll } from '@/features/songs/songs.service'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { saveOwnProfile } from '../profile.service'

// 日本時間 2037年6月4日 12:00
const NOW = new Date('2037-06-04T03:00:00.000Z')

let admin: Actor
beforeAll(async () => {
  admin = await createTestUser('admin')
})
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

const rename = (actor: Actor, name: string) => saveOwnProfile(actor, { name, bio: '', instruments: [], emailNotifications: false }, NOW)

/** 課題曲1つのライブ。担当は [楽器, 名前] で渡す */
async function newEvent(parts: [string, string][], date = '2037-07-01T18:00'): Promise<string> {
  const songs = JSON.stringify([{ title: '曲A', sheetUrl: '', youtubeUrl: '', parts: parts.map(([instrument, player]) => ({ instrument, player })) }])
  return (await createScheduleAsAdmin(admin, { kind: 'event', title: '夏のライブ', date, location: '', locationUrl: '', content: '', songs })).id
}
const partsOf = async (id: string) => (await getSchedule(admin, 'event', id)).songs.flatMap(({ parts }) => parts.map(({ instrument, player }) => `${instrument}:${player}`))

/** 候補が1曲の投票。担当は [入れた人, 名前] で渡す */
async function newSongPoll(parts: [Actor, string][]): Promise<string> {
  const pollId = await createSongPollAsAdmin(admin, { title: '次の曲', description: '', eventId: '', deadline: '' }, { carryOver: false }, NOW)
  await addCandidatesFromText(admin, pollId, '曲B')
  const [candidate] = (await getSongPoll(admin, pollId)).candidates
  for (const [actor, player] of parts) await addSongPart(actor, pollId, candidate.id, { instrument: 'bass', player })
  return pollId
}
const pollPartsOf = async (id: string) => (await getSongPoll(admin, id)).candidates[0].parts.map(({ player }) => player)

describe('名前を変えたとき', () => {
  it('これからのライブの自分の担当も新しい名前になり、自分で外れられる。ほかの人の担当と、編集中かを見分ける更新時刻は変わらない', async () => {
    const member = await createTestUser('member')
    const id = await newEvent([['vocal', 'ほかの人'], ['drums', '']])
    await joinEventSong(member, id, { index: 0, title: '曲A' }, 'drums', NOW)
    const undated = await newEvent([['bass', member.name!]])
    // 日時が未定のライブは、画面では作れない（以前のデータにある）
    await prisma.event.update({ where: { id: undated }, data: { date: null } })
    const { updatedAt } = await prisma.event.findUniqueOrThrow({ where: { id } })

    const renamed = { ...member, name: `${member.name} 葵` }
    await rename(member, renamed.name)

    expect(await partsOf(id)).toEqual(['vocal:ほかの人', `drums:${renamed.name}`])
    expect(await partsOf(undated)).toEqual([`bass:${renamed.name}`])
    expect((await prisma.event.findUniqueOrThrow({ where: { id } })).updatedAt).toEqual(updatedAt)
    await leaveEventSong(renamed, id, { index: 0, title: '曲A' }, 'drums', NOW)
    // 空いていた担当に入った人なので、空きに戻る
    expect(await partsOf(id)).toEqual(['vocal:ほかの人', 'drums:'])
  })

  it('終わったライブの担当と、ほかの人が投票に入れた担当は変えない。自分で入れた担当は、決まった投票でも変える', async () => {
    const member = await createTestUser('member')
    const before = member.name!
    const [yesterday, today] = [await newEvent([['drums', before]], '2037-06-03T18:00'), await newEvent([['drums', before]], '2037-06-04T09:00')]
    const [open, closed] = [await newSongPoll([[member, before]]), await newSongPoll([[member, before]])]
    const byOther = await newSongPoll([[admin, before]])
    await decideSongPoll(admin, closed, { candidateIds: [(await getSongPoll(admin, closed)).candidates[0].id], eventId: '' }, NOW)

    const after = `${before} 葵`
    await rename(member, after)

    expect([await partsOf(yesterday), await partsOf(today)]).toEqual([[`drums:${before}`], [`drums:${after}`]])
    expect([await pollPartsOf(open), await pollPartsOf(closed), await pollPartsOf(byOther)]).toEqual([[after], [after], [before]])
  })

  it('前の名前か新しい名前が、ほかのメンバーの担当にも読めるときは、だれの担当か分からなくなるので変えない', async () => {
    const other = await createTestUser('member', { name: '結合試験 一郎' })
    // 同じ名前、空白だけが違う名前、名字だけの名前
    for (const name of [other.name!, '結合試験一郎', '結合試験']) {
      const member = await createTestUser('member')
      const before = member.name!
      const id = await newEvent([['drums', before], ['bass', other.name!], ['vocal', '結合試験']])
      const parts = await partsOf(id)
      await rename(member, name)
      expect(await partsOf(id)).toEqual(parts)
      await rename(member, before)
      expect(await partsOf(id)).toEqual(parts)
    }
  })
})
