import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { renameVideoSongs } from '@/features/posts/post-songs.service'
import { deleteScheduleAction, saveScheduleAction } from '../schedule.actions'
import { createScheduleAsAdmin, getSchedule } from '../schedule.service'

// メールの送信・ログイン・Next.js の「応答のあとに動かす」「画面を作り直す」だけを代役にする
const send = jest.fn().mockResolvedValue({ data: [{ id: 'mail_1' }], error: null })
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ batch: { send } })),
}))
process.env.RESEND_API_KEY = 're_integration_mocked'

const later: (() => Promise<unknown>)[] = []
jest.mock('next/server', () => ({ after: (task: () => Promise<unknown>) => later.push(task) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
let actor: Actor
jest.mock('@/lib/session', () => ({ requireUser: async () => actor }))
// 動画の曲名の直しは、失敗したときを試すために差し替えられるようにする（ふだんは本物が動く）
jest.mock('@/features/posts/post-songs.service', () => {
  const actual = jest.requireActual('@/features/posts/post-songs.service')
  return { ...actual, renameVideoSongs: jest.fn(actual.renameVideoSongs) }
})

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

/** 画面の操作をして、移った先のパスと、そのあと送られたメールの件名を返す */
async function run(operation: () => Promise<unknown>): Promise<{ path: string; subjects: string[] }> {
  send.mockClear()
  const path = await operation().then(
    (state) => JSON.stringify(state),
    // redirect() は、digest に移る先の入った例外を投げる
    (err: { digest?: string }) => err.digest?.split(';')[2] ?? String(err)
  )
  await Promise.all(later.splice(0).map((task) => task()))
  const subjects = send.mock.calls.flatMap(([batch]) => (batch as { subject: string }[]).map((mail) => mail.subject))
  return { path, subjects: [...new Set(subjects)] }
}

it('画面で日時か場所を変えたときと、予定を消したときに、メールが送られる。内容だけを直したときは送られない', async () => {
  actor = await createTestUser('admin')
  await createTestUser('member', { emailNotifications: true })
  const form = (over: Record<string, string> = {}) => {
    const data = new FormData()
    const values = { kind: 'activity', title: '結合テストの画面', date: '2037-06-06T19:00', location: 'スタジオ難波', locationUrl: '', content: '', ...over }
    for (const [name, value] of Object.entries(values)) data.set(name, value)
    return data
  }

  const { path, subjects } = await run(() => saveScheduleAction({ error: null }, form()))
  expect(subjects).toEqual([expect.stringContaining('結合テストの画面')])
  const id = path.split('/').at(-1)!
  const edit = async (over: Record<string, string>) => {
    const { version } = await getSchedule(actor, 'activity', id)
    return run(() => saveScheduleAction({ error: null }, form({ targetId: id, baseVersion: version, ...over })))
  }

  expect(await edit({ content: '集合は10分前' })).toEqual({ path, subjects: [] })
  expect(await edit({ location: 'スタジオ梅田' })).toEqual({ path, subjects: ['【BOLD軽音】予定の変更「結合テストの画面」'] })
  expect(await run(() => deleteScheduleAction('activity', id))).toEqual({ path: '/activity-schedules', subjects: ['【BOLD軽音】予定の取り消し「結合テストの画面」'] })
})

it('ライブを保存したあと、動画に付いた曲名だけを直せなくても、保存できたことにして、変更を知らせる', async () => {
  actor = await createTestUser('admin')
  await createTestUser('member', { emailNotifications: true })
  const songs = [{ title: '曲A', sheetUrl: '', youtubeUrl: '', parts: [] }]
  const { id } = await createScheduleAsAdmin(actor, { kind: 'event', title: '結合テストのライブ', date: '2037-06-06T19:00', location: '', locationUrl: '', content: '', songs: JSON.stringify(songs) })
  const data = new FormData()
  const values = { targetId: id, baseVersion: (await getSchedule(actor, 'event', id)).version, kind: 'event', title: '結合テストのライブ', date: '2037-06-07T19:00', location: '', locationUrl: '', content: '', songs: JSON.stringify([{ ...songs[0], title: '曲エー', was: '曲A' }]) }
  for (const [name, value] of Object.entries(values)) data.set(name, value)
  jest.mocked(renameVideoSongs).mockRejectedValueOnce(new Error('データベースにつながらない'))

  expect(await run(() => saveScheduleAction({ error: null }, data))).toEqual({ path: `/events/${id}`, subjects: ['【BOLD軽音】予定の変更「結合テストのライブ」'] })
  expect(renameVideoSongs).toHaveBeenCalledTimes(1)
  expect((await getSchedule(actor, 'event', id)).songs.map((song) => song.title)).toEqual(['曲エー'])
})
