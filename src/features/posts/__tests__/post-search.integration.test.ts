import { createScheduleAsAdmin, deleteScheduleAsAdmin } from '@/features/schedule/schedule.service'
import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { createPostAsAdmin, searchPublishedPosts } from '../posts.service'

let admin: Actor & { name: string | null }
let member: Actor & { name: string | null }
beforeAll(async () => {
  admin = await createTestUser('admin')
  member = await createTestUser('member', { name: '検索試しの参加者' })
})
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

const post = (over: Record<string, unknown>) => createPostAsAdmin(admin, { title: '検索試しの報告', content: '', youtubeUrls: [], videoUrls: [], images: [], participantIds: [], status: 'published', ...over })
const schedule = (over: Record<string, unknown>) => createScheduleAsAdmin(admin, { kind: 'event', title: '検索試しの予定', date: '2027-03-20T19:00', location: '', locationUrl: '', content: '', ...over })
const titles = async (viewer: Actor | null, query: string) => (await searchPublishedPosts(viewer, query)).hits.map((hit) => hit.title)

it('もとの予定の題名・場所・課題曲で探せるのは、ログインしている人だけ。本文と参加した人は、だれでも探せる', async () => {
  const songs = JSON.stringify([{ title: '検索試しのロビンソン', sheetUrl: '', youtubeUrl: '', parts: [] }])
  const { id: event } = await schedule({ title: '検索試しの定期演奏会', location: '検索試しホール', songs })
  const { id: activity } = await schedule({ kind: 'activity', location: '検索試しスタジオ' })
  await post({ title: '検索イベント', content: '検索試しの本文', participantIds: [member.id], sourceKind: 'event', sourceId: event })
  await post({ title: '検索練習', sourceKind: 'activity', sourceId: activity })
  for (const [query, title] of [['定期演奏会 検索試し', '検索イベント'], ['検索試しホール', '検索イベント'], ['検索試しのろびんそん', '検索イベント'], ['検索試しスタジオ', '検索練習']]) {
    expect([query, await titles(member, query)]).toEqual([query, [title]])
    expect([query, await titles(null, query)]).toEqual([query, []])
  }
  for (const viewer of [member, null]) {
    expect(await titles(viewer, '検索試しの本文')).toEqual(['検索イベント'])
    expect(await titles(viewer, '検索試しの参加者')).toEqual(['検索イベント'])
  }
})

it('下書きは、管理者の検索にも出ない。もとの予定が消えていても探せる', async () => {
  await post({ title: '検索の下書き', content: '検索試しの下書きの本文', status: 'draft' })
  expect(await titles(admin, '検索試しの下書き')).toEqual([])
  const { id } = await schedule({ location: '検索試しの消えた場所' })
  await post({ title: '検索の残った報告', content: '検索試しの残った本文', sourceKind: 'event', sourceId: id })
  await deleteScheduleAsAdmin(admin, 'event', id, new Date())
  expect(await titles(member, '検索試しの残った')).toEqual(['検索の残った報告'])
  expect(await titles(member, '検索試しの消えた場所')).toEqual([])
})

it('新しい順に50件まで返し、全部の数も返す', async () => {
  await prisma.post.createMany({ data: Array.from({ length: 52 }, (_, i) => ({ title: `検索の束 ${i}`, content: '', status: 'published', userId: admin.id, createdAt: new Date(Date.UTC(2027, 0, 1 + i)) })) })
  const { hits, total } = await searchPublishedPosts(null, '検索の束')
  expect([hits.length, total, hits[0].title]).toEqual([50, 52, '検索の束 51'])
})
