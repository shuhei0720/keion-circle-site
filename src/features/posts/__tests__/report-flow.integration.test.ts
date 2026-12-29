// 予定 → 出欠 → 活動報告の下書き → 公開 までの流れを、DB をまたいで確かめる。
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { imagePublicBase, videoPublicBase } from '@/lib/storage-urls'
import { answerAttendance, createScheduleAsAdmin, deleteScheduleAsAdmin, getSchedule, listSchedules } from '@/features/schedule/schedule.service'
import type { Actor } from '@/lib/session'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import {
  addPostComment,
  createPostAsAdmin,
  deletePostAsAdmin,
  getPost,
  getPostNeighbors,
  getReportDraft,
  listDrafts,
  listPosts,
  removePostComment,
  listPostEntries,
  setLike,
  updatePostAsAdmin,
} from '../posts.service'
import { reportTemplate } from '../report-template.logic'

const now = new Date('2027-04-01T03:00:00Z')
// 出欠は、予定（3月20日）の前に答える
const beforeEvent = new Date('2027-03-10T03:00:00Z')

const scheduleInput = (over: Record<string, unknown> = {}) => ({
  kind: 'activity',
  title: '結合テストの定期練習',
  date: '2027-03-20T19:00',
  location: 'スタジオ梅田',
  locationUrl: '',
  content: '新曲を合わせます',
  ...over,
})

const postInput = (over: Record<string, unknown> = {}) => ({
  title: '結合テストの活動報告',
  content: '本文',
  youtubeUrls: [],
  videoUrls: [],
  images: [],
  participantIds: [],
  status: 'published',
  ...over,
})

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('開催後の報告づくり', () => {
  it('予定から、参加と答えた人を取り込んだ下書きを作れる', async () => {
    const admin = await createTestUser('admin', { name: '報告する管理者' })
    const going = await createTestUser('member', { name: '参加した人' })
    const maybe = await createTestUser('member', { name: '未定の人' })
    const absent = await createTestUser('member', { name: '欠席した人' })
    const schedule = await createScheduleAsAdmin(admin, scheduleInput())
    await answerAttendance(going, 'activity', schedule.id, 'yes', beforeEvent)
    await answerAttendance(maybe, 'activity', schedule.id, 'maybe', beforeEvent)
    await answerAttendance(absent, 'activity', schedule.id, 'no', beforeEvent)

    const draft = await getReportDraft(admin, 'activity', schedule.id)
    expect(draft.title).toBe('3月20日 結合テストの定期練習 活動報告')
    expect(draft.participantIds).toEqual([going.id])
    expect(draft.parts).toMatchObject({ place: 'スタジオ梅田', people: ['参加した人'], songs: [] })
    expect(draft.source).toEqual({ kind: 'activity', id: schedule.id })
    expect(draft.existingPostId).toBeNull()
  })

  it('練習には、次のライブの課題曲を用意する。前のライブ・日時未定のライブ・その次のライブの曲は出さない', async () => {
    const admin = await createTestUser('admin')
    const live = (title: string, date: string | null, song: string | null) =>
      prisma.event.create({ data: { title, content: '', date: date ? new Date(date) : null, songs: song && JSON.stringify([{ title: song, sheetUrl: '', youtubeUrl: '', parts: [] }]), userId: admin.id } })
    const practice = await createScheduleAsAdmin(admin, scheduleInput({ date: '2097-03-20T19:00' }))
    const { date } = await getSchedule(admin, 'activity', practice.id)
    const after = (days: number) => new Date(date!.getTime() + days * 86_400_000).toISOString()
    const lives = [await live('前のライブ', after(-1), '前の曲'), await live('未定のライブ', null, '未定の曲'), await live('その次のライブ', after(9), '先の曲'), await live('次のライブ', after(8), '次の曲')]
    try {
      expect(await getReportDraft(admin, 'activity', practice.id)).toMatchObject({ parts: { songs: [] }, nextSongs: [{ title: '次の曲' }] })
      // 同じ日のライブは、その練習が向かうライブ。課題曲がまだ無ければ、先のライブの曲で埋めない
      lives.push(await live('課題曲の無いライブ', after(1), null))
      expect((await getReportDraft(admin, 'activity', practice.id)).nextSongs).toEqual([])
      lives.push(await live('同じ日のライブ', after(0), '当日の曲'))
      expect((await getReportDraft(admin, 'activity', practice.id)).nextSongs).toEqual([{ title: '当日の曲' }])
      expect(await getReportDraft(admin, 'event', lives[0].id)).toMatchObject({ parts: { kind: 'event', songs: [{ title: '前の曲' }] }, nextSongs: [] })
    } finally {
      await prisma.event.deleteMany({ where: { id: { in: lives.map(({ id }) => id) } } })
    }
  })

  it('報告を公開すると、予定の側から報告へたどれる。同じ予定の報告は2つ作れない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const schedule = await createScheduleAsAdmin(admin, scheduleInput())
    const draft = await getReportDraft(admin, 'activity', schedule.id)

    const saved = await createPostAsAdmin(admin, postInput({ title: draft.title, content: reportTemplate(draft.parts), status: 'draft', sourceKind: 'activity', sourceId: schedule.id }))
    expect(saved.newlyPublished).toBe(false)
    // 下書きのあいだは、予定の側には「下書きあり」とだけ出る
    expect(await getSchedule(admin, 'activity', schedule.id)).toMatchObject({ reportPostId: null, draftPostId: saved.id })
    expect((await getReportDraft(admin, 'activity', schedule.id)).existingPostId).toBe(saved.id)

    const published = await updatePostAsAdmin(admin, saved.id, postInput({ title: draft.title, content: '公開する本文' }), now, await versionOf(admin, saved.id))
    expect(published.newlyPublished).toBe(true)
    expect(await getSchedule(member, 'activity', schedule.id)).toMatchObject({ reportPostId: saved.id, draftPostId: null })
    expect((await listSchedules(member)).find((s) => s.id === schedule.id)?.reportPostId).toBe(saved.id)

    await expect(createPostAsAdmin(admin, postInput({ sourceKind: 'activity', sourceId: schedule.id }))).rejects.toThrow('すでにあります')
  })

  it('書いている間に予定が消されても、報告は保存できる（予定とのつながりだけ外れる）', async () => {
    const admin = await createTestUser('admin')
    const schedule = await createScheduleAsAdmin(admin, scheduleInput())
    await deleteScheduleAsAdmin(admin, 'activity', schedule.id, new Date())
    const { id } = await createPostAsAdmin(admin, postInput({ content: '書いた本文', sourceKind: 'activity', sourceId: schedule.id }))
    expect(await getPost(admin, id)).toMatchObject({ content: '書いた本文', source: null })
  })

  it('すでに報告がある予定では、案内先が返る（下書きなら編集画面、公開済みなら報告）', async () => {
    const admin = await createTestUser('admin')
    const schedule = await createScheduleAsAdmin(admin, scheduleInput())
    expect((await getReportDraft(admin, 'activity', schedule.id)).existingPostPath).toBeNull()

    const { id } = await createPostAsAdmin(admin, postInput({ status: 'draft', sourceKind: 'activity', sourceId: schedule.id }))
    expect((await getReportDraft(admin, 'activity', schedule.id)).existingPostPath).toBe(`/posts/${id}/edit`)

    await updatePostAsAdmin(admin, id, postInput(), now, (await getPost(admin, id)).version)
    expect((await getReportDraft(admin, 'activity', schedule.id)).existingPostPath).toBe(`/posts/${id}`)
  })

  it('元の予定が削除されても報告は残り、予定へのリンクだけが外れる', async () => {
    const admin = await createTestUser('admin')
    const schedule = await createScheduleAsAdmin(admin, scheduleInput())
    const { id } = await createPostAsAdmin(admin, postInput({ sourceKind: 'activity', sourceId: schedule.id }))
    expect((await getPost(admin, id)).source).toEqual({ kind: 'activity', id: schedule.id })

    await deleteScheduleAsAdmin(admin, 'activity', schedule.id, new Date())
    const post = await getPost(admin, id)
    expect(post.source).toBeNull()
    expect(post.title).toBe(postInput().title)
  })

  it('参加メンバーに、もういない人の ID が混ざっていても保存できる（その人だけ外れる）', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createPostAsAdmin(admin, postInput({ participantIds: [member.id, 'cm000000000000000000gone1'] }))
    expect((await getPost(null, id)).participants.map((p) => p.id)).toEqual([member.id])

    await updatePostAsAdmin(admin, id, postInput({ participantIds: ['cm000000000000000000gone2', member.id, admin.id] }), now, (await getPost(admin, id)).version)
    expect((await getPost(null, id)).participants.map((p) => p.id).sort()).toEqual([member.id, admin.id].sort())
  })

  it('メンバーは、下書きを作ることも、報告を書くこともできない', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const schedule = await createScheduleAsAdmin(admin, scheduleInput())
    await expect(getReportDraft(member, 'activity', schedule.id)).rejects.toThrow(ForbiddenError)
    await expect(createPostAsAdmin(member, postInput())).rejects.toThrow(ForbiddenError)
    await expect(createScheduleAsAdmin(member, scheduleInput())).rejects.toThrow(ForbiddenError)
  })
})

/** 編集画面を開いたときに受け取る版 */
const versionOf = async (actor: Parameters<typeof getPost>[0], id: string) => (await getPost(actor, id)).version

describe('下書きと公開', () => {
  it('下書きは、いくつあってもすべて一覧に出る。最後に保存した順に並ぶ', async () => {
    const admin = await createTestUser('admin')
    const ids: string[] = []
    for (let i = 0; i < 22; i++) ids.push((await createPostAsAdmin(admin, postInput({ title: `下書き${i}`, status: 'draft' }))).id)
    await updatePostAsAdmin(admin, ids[0], postInput({ title: '直した下書き', status: 'draft' }), now, await versionOf(admin, ids[0]))
    const mine = (await listDrafts(admin)).filter((post) => ids.includes(post.id))
    expect(mine).toHaveLength(22)
    expect(mine[0].id).toBe(ids[0])
    expect(mine[0].savedAt.getTime()).toBeGreaterThan(mine[0].createdAt.getTime())
  })

  it('下書きは、管理者にしか見えない（メンバーと未ログインには存在も知らせない）', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createPostAsAdmin(admin, postInput({ title: '下書きの報告', status: 'draft' }))

    await expect(getPost(admin, id)).resolves.toMatchObject({ status: 'draft' })
    await expect(getPost(member, id)).rejects.toThrow(NotFoundError)
    await expect(getPost(null, id)).rejects.toThrow(NotFoundError)
    expect((await listDrafts(admin)).some((p) => p.id === id)).toBe(true)
    await expect(listDrafts(member)).rejects.toThrow(ForbiddenError)
    expect((await listPosts({ perPage: 100 })).items.some((p) => p.id === id)).toBe(false)
    // 下書きには、いいねもコメントもできない
    await expect(setLike(member, id, true)).rejects.toThrow(NotFoundError)
    await expect(addPostComment(member, id, 'こんにちは')).rejects.toThrow(NotFoundError)
  })

  it('公開した日時が、報告の日付になる。いちど公開したら下書きには戻らない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createPostAsAdmin(admin, postInput({ status: 'draft' }))
    await updatePostAsAdmin(admin, id, postInput(), now, await versionOf(admin, id))
    expect((await getPost(null, id)).createdAt.toISOString()).toBe(now.toISOString())

    const again = await updatePostAsAdmin(admin, id, postInput({ status: 'draft', content: '直した本文' }), new Date('2027-05-01T00:00:00Z'), await versionOf(admin, id))
    expect(again.newlyPublished).toBe(false)
    const post = await getPost(null, id)
    expect(post.status).toBe('published')
    expect(post.content).toBe('直した本文')
    expect(post.createdAt.toISOString()).toBe(now.toISOString())
  })

  it('参加メンバーは、保存した一覧に置き換わる', async () => {
    const admin = await createTestUser('admin')
    const a = await createTestUser('member')
    const b = await createTestUser('member')
    const { id } = await createPostAsAdmin(admin, postInput({ participantIds: [a.id, b.id] }))
    expect((await getPost(null, id)).participants.map((p) => p.id).sort()).toEqual([a.id, b.id].sort())
    await updatePostAsAdmin(admin, id, postInput({ participantIds: [b.id] }), now, await versionOf(admin, id))
    expect((await getPost(null, id)).participants.map((p) => p.id)).toEqual([b.id])
  })
})

describe('写真・動画の片付け', () => {
  // サーバーが付ける名前と同じ形（13桁の時刻 - 12桁の16進数）
  const imageNames: Record<string, string> = { keep: 'aaaaaaaaaaa1', drop: 'aaaaaaaaaaa2', added: 'aaaaaaaaaaa3', one: 'aaaaaaaaaaa4' }
  const image = (name: string) => `${imagePublicBase()}/event-reports/1766620800000-${imageNames[name]}.jpg`
  const video = (name: string) => `${videoPublicBase()}/videos/1766620800000-${name}.mp4`

  it('更新で外した写真・動画だけを、片付けの対象として返す', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createPostAsAdmin(admin, postInput({ images: [image('keep'), image('drop')], videoUrls: [video('aaaaaaaa')] }))
    const updated = await updatePostAsAdmin(admin, id, postInput({ images: [image('keep'), image('added')], videoUrls: [] }), now, await versionOf(admin, id))
    expect(updated.removedMedia.sort()).toEqual([image('drop'), video('aaaaaaaa')].sort())
  })

  it('2人が同じ報告を開いて順に保存すると、あとの人の保存は止まる（先の人が足した写真を消さない）', async () => {
    const first = await createTestUser('admin')
    const second = await createTestUser('admin')
    const { id } = await createPostAsAdmin(first, postInput({ images: [image('keep')] }))
    // 2人とも、同じ時点の編集画面を開く
    const opened = await versionOf(first, id)

    // 1人目が写真を足して保存する
    await updatePostAsAdmin(first, id, postInput({ images: [image('keep'), image('added')] }), now, opened)

    // 2人目は、足された写真を知らない画面のまま保存しようとする
    await expect(updatePostAsAdmin(second, id, postInput({ images: [image('keep')], content: '2人目の本文' }), now, opened)).rejects.toThrow('この報告が更新されました')
    const post = await getPost(null, id)
    expect(post.images).toEqual([image('keep'), image('added')])
    expect(post.content).not.toBe('2人目の本文')

    // 読み込み直せば、保存できる
    const saved = await updatePostAsAdmin(second, id, postInput({ images: post.images, content: '2人目の本文' }), now, post.version)
    expect(saved.removedMedia).toEqual([])
    expect((await getPost(null, id)).content).toBe('2人目の本文')
  })

  it('版を付けずに（あるいは でたらめな版で）更新することはできない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createPostAsAdmin(admin, postInput())
    await expect(updatePostAsAdmin(admin, id, postInput({ content: '上書き' }), now, '')).rejects.toThrow(ValidationError)
    await expect(updatePostAsAdmin(admin, id, postInput({ content: '上書き' }), now, '2020-01-01T00:00:00.000Z')).rejects.toThrow(ValidationError)
    expect((await getPost(null, id)).content).not.toBe('上書き')
  })

  it('削除すると、付いていた写真・動画をすべて返す', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createPostAsAdmin(admin, postInput({ images: [image('one')], videoUrls: [video('bbbbbbbb')] }))
    const { removedMedia } = await deletePostAsAdmin(admin, id)
    expect(removedMedia).toEqual([image('one'), video('bbbbbbbb')])
    await expect(getPost(admin, id)).rejects.toThrow(NotFoundError)
  })

  it('外部の画像や動画の URL は、保存できない', async () => {
    const admin = await createTestUser('admin')
    await expect(createPostAsAdmin(admin, postInput({ images: ['https://evil.example/x.jpg'] }))).rejects.toThrow(ValidationError)
    await expect(createPostAsAdmin(admin, postInput({ videoUrls: ['https://evil.example/x.mp4'] }))).rejects.toThrow(ValidationError)
  })
})

describe('いいねとコメント', () => {
  it('いいねは1人1回。取り消せる', async () => {
    const admin = await createTestUser('admin')
    const member = await createTestUser('member')
    const { id } = await createPostAsAdmin(admin, postInput())
    await setLike(member, id, true)
    await setLike(member, id, true)
    expect(await getPost(member, id)).toMatchObject({ likeCount: 1, likedByViewer: true })
    // 一覧にも、見ている人ごとに出る。ログインしていなければ、押したかどうかは無い
    const inList = async (viewer: Actor | null) => (await listPostEntries(viewer)).items.find((post) => post.id === id)
    expect(await inList(member)).toMatchObject({ likeCount: 1, likedByViewer: true })
    expect(await inList(admin)).toMatchObject({ likeCount: 1, likedByViewer: false })
    expect(await inList(null)).toMatchObject({ likeCount: 1, likedByViewer: null })
    await setLike(member, id, false)
    expect(await getPost(member, id)).toMatchObject({ likeCount: 0, likedByViewer: false })
  })

  it('コメントを消せるのは、書いた本人と管理者だけ', async () => {
    const admin = await createTestUser('admin')
    const writer = await createTestUser('member')
    const other = await createTestUser('member')
    const { id } = await createPostAsAdmin(admin, postInput())
    await addPostComment(writer, id, '  おつかれさまでした  ')
    await addPostComment(writer, id, '2つ目')
    const [first, second] = (await getPost(writer, id)).comments
    expect(first.content).toBe('おつかれさまでした')

    await expect(removePostComment(other, first.id)).rejects.toThrow(ForbiddenError)
    await removePostComment(writer, first.id)
    await removePostComment(admin, second.id)
    expect((await getPost(writer, id)).comments).toHaveLength(0)
  })

  it('空のコメント・長すぎるコメントは書けない', async () => {
    const admin = await createTestUser('admin')
    const { id } = await createPostAsAdmin(admin, postInput())
    await expect(addPostComment(admin, id, '   ')).rejects.toThrow(ValidationError)
    await expect(addPostComment(admin, id, 'あ'.repeat(1001))).rejects.toThrow(ValidationError)
  })
})

describe('前後の活動報告', () => {
  it('公開した順に行き来できる。下書きは飛ばし、端では片方だけになる。同じ時刻でも迷子にならない', async () => {
    const admin = await createTestUser('admin')
    // ほかのデータと混ざらないように、ずっと昔の日付にする
    const create = (title: string, at: string, status = 'published') =>
      prisma.post.create({ data: { title, content: '', createdAt: new Date(at), status, userId: admin.id }, select: { id: true } })
    const first = await create('前後1', '1990-01-01T00:00:00Z')
    await create('前後 下書き', '1990-01-02T00:00:00Z', 'draft')
    const same = [await create('前後2', '1990-01-03T00:00:00Z'), await create('前後3', '1990-01-03T00:00:00Z')].sort((a, b) => (a.id < b.id ? -1 : 1))
    const neighbors = async (id: string) => {
      const { older, newer } = await getPostNeighbors(await getPost(admin, id))
      return [older?.id ?? null, newer?.id ?? null]
    }
    expect(await neighbors(first.id)).toEqual([null, same[0].id])
    expect(await neighbors(same[0].id)).toEqual([first.id, same[1].id])
    expect((await neighbors(same[1].id))[0]).toBe(same[0].id)
  })
})
