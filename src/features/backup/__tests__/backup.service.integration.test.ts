import { gunzipSync } from 'node:zlib'
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { sendNotice } from '@/lib/notifications'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { restoreBackup } from '../../../../scripts/lib/restore-backup.js'
import { getBackupOverview, runScheduledBackup, takeBackupNow } from '../backup.service'

// 保存先（R2）だけを代役にする。データベースと自分のコードは本物を使う
const stored = new Map<string, Uint8Array>()
let failPut: Error | null = null
jest.mock('@/lib/r2', () => ({
  R2_BUCKET_NAME: 'public-videos',
  r2Client: {
    send: async (command: { constructor: { name: string }; input: { Bucket: string; Key: string; Body?: Uint8Array; Prefix?: string } }) => {
      const { Bucket, Key, Body, Prefix } = command.input
      if (Bucket !== 'it-backup') throw new Error(`想定外のバケット: ${Bucket}`)
      switch (command.constructor.name) {
        case 'PutObjectCommand':
          if (failPut) throw failPut
          stored.set(Key, Body!)
          return {}
        case 'ListObjectsV2Command':
          return { Contents: [...stored].filter(([key]) => key.startsWith(Prefix!)).map(([key, body]) => ({ Key: key, Size: body.length })) }
        case 'DeleteObjectCommand':
          stored.delete(Key)
          return {}
        default:
          throw new Error(`想定外の操作: ${command.constructor.name}`)
      }
    },
  },
}))
jest.mock('@/lib/notifications', () => ({ ...jest.requireActual('@/lib/notifications'), sendNotice: jest.fn(async () => ({ sent: 0, failed: 0 })) }))

const notice = jest.mocked(sendNotice)
const RANDOM = '0123456789abcdef'
const contentOf = (key: string) => gunzipSync(stored.get(key)!).toString('utf8')

beforeEach(() => {
  process.env.BACKUP_BUCKET_NAME = 'it-backup'
  stored.clear()
  failPut = null
  notice.mockClear()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('自動バックアップ', () => {
  it('短い間だけ使うものと使っていない鍵以外の、全部のテーブルが入る', async () => {
    const { key } = await runScheduledBackup(new Date())
    const names = JSON.parse(contentOf(key)).tables.map((table: { name: string }) => table.name)
    const all = await prisma.$queryRaw<{ name: string }[]>`SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public'`
    const skipped = ['Account', 'RateLimit', 'Session', 'VerificationToken']
    expect([...names, ...skipped].sort()).toEqual(all.map((row) => row.name).filter((name) => name !== '_prisma_migrations').sort())
    expect(names).toEqual(expect.arrayContaining(['User', 'Post', 'PollAnswer']))
  })

  it('消えたデータを、元と同じ内容で戻せる。残っているデータは書き換えない', async () => {
    const author = await createTestUser('admin', { name: '控えの確認 "引用符"\n改行' })
    const stays = await createTestUser('member', { name: '変更前の名前' })
    const post = await prisma.post.create({
      data: { title: '消える報告', content: '一行目\n二行目 😀', userId: author.id, images: ['https://example.com/a.jpg', 'https://example.com/b.jpg'], createdAt: new Date('2026-10-11T12:34:56.789Z') },
    })
    await prisma.comment.create({ data: { content: '残したいコメント', postId: post.id, userId: stays.id } })
    const poll = await prisma.poll.create({
      data: { title: '消える日程調整', userId: author.id, options: { create: [{ startsAt: new Date('2027-01-16T13:00:00Z') }] }, responses: { create: [{ userId: stays.id }] } },
      include: { options: true, responses: true },
    })
    await prisma.pollAnswer.create({ data: { optionId: poll.options[0].id, responseId: poll.responses[0].id, value: 'yes' } })
    const snapshot = () =>
      prisma.$queryRaw`
        SELECT to_jsonb(p) AS row FROM "Post" p WHERE p.id = ${post.id}
        UNION ALL SELECT to_jsonb(c) FROM "Comment" c WHERE c."postId" = ${post.id}
        UNION ALL SELECT to_jsonb(q) FROM "Poll" q WHERE q.id = ${poll.id}
        UNION ALL SELECT to_jsonb(o) FROM "PollOption" o WHERE o."pollId" = ${poll.id}
        UNION ALL SELECT to_jsonb(r) FROM "PollResponse" r WHERE r."pollId" = ${poll.id}
        UNION ALL SELECT to_jsonb(a) FROM "PollAnswer" a WHERE a."optionId" = ${poll.options[0].id}`
    const before = await snapshot()
    expect(before).toHaveLength(6)

    const { key } = await runScheduledBackup(new Date())
    await prisma.post.delete({ where: { id: post.id } })
    await prisma.poll.delete({ where: { id: poll.id } })
    await prisma.user.update({ where: { id: stays.id }, data: { name: '変更後の名前' } })
    expect(await snapshot()).toHaveLength(0)

    // 数えるだけなら、何も変わらない
    const counted = await restoreBackup(prisma, contentOf(key), { apply: false })
    expect(counted.tables.find((row) => row.table === 'Comment')?.restored).toBe(1)
    expect(await snapshot()).toHaveLength(0)

    await restoreBackup(prisma, contentOf(key), { apply: true })
    expect(await snapshot()).toEqual(before)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: stays.id } })).name).toBe('変更後の名前')
  })

  it('わざと削除したメンバーは、頼んだときだけ戻る。戻さないときも、だれがいないかは分かる', async () => {
    const left = await createTestUser('admin', { name: '退会した人' })
    const schedule = await prisma.activitySchedule.create({ data: { title: '作った人のいない予定', content: '', date: new Date('2027-02-01T13:00:00Z'), userId: left.id } })
    const post = await prisma.post.create({ data: { title: '退会した人の報告', content: '本文', userId: left.id } })
    const { key } = await runScheduledBackup(new Date())
    await prisma.activitySchedule.delete({ where: { id: schedule.id } })
    await prisma.user.delete({ where: { id: left.id } })

    const { tables, missingUsers } = await restoreBackup(prisma, contentOf(key), { apply: true })
    expect(missingUsers).toContainEqual({ name: '退会した人', role: 'admin', restored: false })
    expect(await prisma.user.findUnique({ where: { id: left.id } })).toBeNull()
    // 作った人が必須の報告は戻さず、作った人が空でもよい予定は、空にして戻す
    expect(await prisma.post.findUnique({ where: { id: post.id } })).toBeNull()
    expect(tables.find((row) => row.table === 'Post')?.note).toContain('参照先')
    expect(tables.find((row) => row.table === 'ActivitySchedule')?.note).toContain('空にして戻す')
    expect(await prisma.activitySchedule.findUniqueOrThrow({ where: { id: schedule.id } })).toMatchObject({ title: '作った人のいない予定', userId: null })

    // テーブルを絞っていても、メンバーは頼まれたとおりに戻す
    const again = await restoreBackup(prisma, contentOf(key), { apply: true, withUsers: true, only: ['Post'] })
    expect(again.missingUsers).toContainEqual({ name: '退会した人', role: 'admin', restored: true })
    expect(await prisma.user.findUniqueOrThrow({ where: { id: left.id } })).toMatchObject({ name: '退会した人', role: 'admin' })
    expect(await prisma.post.findUnique({ where: { id: post.id } })).not.toBeNull()
  })

  it('同じメールアドレスで登録し直した人は、戻したことにしない', async () => {
    const before = await createTestUser('member', { name: '登録し直した人' })
    const { key } = await runScheduledBackup(new Date())
    await prisma.user.delete({ where: { id: before.id } })
    const now = await createTestUser('member', { name: '登録し直した人' })
    await prisma.user.update({ where: { id: now.id }, data: { email: before.email } })
    const { missingUsers } = await restoreBackup(prisma, contentOf(key), { apply: true, withUsers: true })
    expect(missingUsers).toContainEqual({ name: '登録し直した人', role: 'member', restored: false })
    expect(await prisma.user.findMany({ where: { email: before.email }, select: { id: true } })).toEqual([{ id: now.id }])
  })

  it('答え直した日程調整があっても、全体が失敗しない。いまの回答が残る', async () => {
    const member = await createTestUser('member')
    const poll = await prisma.poll.create({
      data: { title: '答え直す日程調整', userId: member.id, options: { create: [{ startsAt: new Date('2027-01-16T13:00:00Z') }] } },
      include: { options: true },
    })
    const answer = (value: string) =>
      prisma.pollResponse.create({ data: { pollId: poll.id, userId: member.id, answers: { create: [{ optionId: poll.options[0].id, value }] } } })
    const before = await answer('yes')
    const lost = await prisma.post.create({ data: { title: '一緒に消えた報告', content: '本文', userId: member.id } })
    const { key } = await runScheduledBackup(new Date())
    await prisma.pollResponse.delete({ where: { id: before.id } })
    const now = await answer('no')
    await prisma.post.delete({ where: { id: lost.id } })

    await restoreBackup(prisma, contentOf(key), { apply: true })
    expect(await prisma.post.findUnique({ where: { id: lost.id } })).not.toBeNull()
    const responses = await prisma.pollResponse.findMany({ where: { pollId: poll.id }, include: { answers: true } })
    expect(responses.map((response) => [response.id, response.answers.map((a) => a.value)])).toEqual([[now.id, ['no']]])
  })

  it('戻すテーブルを絞れる。名前を間違えたら、何もせずに止める', async () => {
    const author = await createTestUser('admin')
    const post = await prisma.post.create({ data: { title: '戻す報告', content: '本文', userId: author.id, likes: { create: [{ userId: author.id }] } } })
    const { key } = await runScheduledBackup(new Date())
    await prisma.post.delete({ where: { id: post.id } })
    await expect(restoreBackup(prisma, contentOf(key), { apply: true, only: ['Posts'] })).rejects.toThrow('Posts')
    await restoreBackup(prisma, contentOf(key), { apply: true, only: ['Post'] })
    expect(await prisma.post.findUniqueOrThrow({ where: { id: post.id }, include: { likes: true } })).toMatchObject({ title: '戻す報告', likes: [] })
  })

  it('控えにだけある列は、戻せないことを知らせる', async () => {
    const member = await createTestUser('member')
    const post = await prisma.post.create({ data: { title: '列の違い', content: '本文', userId: member.id } })
    const { key } = await runScheduledBackup(new Date())
    await prisma.post.delete({ where: { id: post.id } })
    const document = JSON.parse(contentOf(key))
    const table = document.tables.find((t: { name: string }) => t.name === 'Post')
    table.columns.push('oldColumn')
    for (const row of table.rows) row.oldColumn = 'x'

    const { tables } = await restoreBackup(prisma, JSON.stringify(document), { apply: true, only: ['Post'] })
    expect(tables.find((t) => t.table === 'Post')?.note).toContain('oldColumn')
    expect(await prisma.post.findUnique({ where: { id: post.id } })).toEqual(post)
  })

  it('このサイトのバックアップでないファイルは、読む前に止める', async () => {
    await expect(restoreBackup(prisma, '{"tables":[]}', { apply: true })).rejects.toThrow('このサイトのバックアップではない')
  })

  it('古い分は、保存のあとに消える。知らない名前のファイルには触らない', async () => {
    const now = new Date('2026-12-26T19:00:00Z')
    for (let day = 0; day < 7; day++) stored.set(`db/2026-12-${19 + day}T19-00-00Z-auto-${RANDOM}.json.gz`, new Uint8Array(1))
    stored.set(`db/2026-10-01T19-00-00Z-auto-${RANDOM}.json.gz`, new Uint8Array(1))
    stored.set(`db/2026-10-02T19-00-00Z-auto-${RANDOM}.json.gz`, new Uint8Array(1))
    stored.set('db/memo.txt', new Uint8Array(1))
    await runScheduledBackup(now)
    expect(stored.has(`db/2026-10-01T19-00-00Z-auto-${RANDOM}.json.gz`)).toBe(true)
    expect(stored.has(`db/2026-10-02T19-00-00Z-auto-${RANDOM}.json.gz`)).toBe(false)
    expect(stored.has('db/memo.txt')).toBe(true)
    expect([...stored.keys()].filter((key) => key.startsWith('db/2026-12-26T19-00-00Z-auto-'))).toHaveLength(1)
  })
})

describe('失敗したとき', () => {
  it('サイト管理者にだけ知らせて、失敗として終わる', async () => {
    const siteAdmin = await createTestUser('site_admin', { emailNotifications: true })
    const admin = await createTestUser('admin', { emailNotifications: true })
    const quiet = await createTestUser('site_admin', { emailNotifications: false })
    failPut = Object.assign(new Error('Access Denied'), { name: 'AccessDenied' })
    await expect(runScheduledBackup(new Date())).rejects.toThrow('API トークン')
    expect(notice).toHaveBeenCalledTimes(1)
    const emails = notice.mock.calls[0][0].map((recipient) => recipient.email)
    expect(emails).toContain(siteAdmin.email)
    expect(emails).not.toContain(admin.email)
    expect(emails).not.toContain(quiet.email)
  })

  it('公開されている動画のバケットが指定されていたら、保存しない', async () => {
    process.env.BACKUP_BUCKET_NAME = 'public-videos'
    const siteAdmin = await createTestUser('site_admin')
    await expect(takeBackupNow(siteAdmin, new Date())).rejects.toThrow(ValidationError)
    expect(stored.size).toBe(0)
  })
})

describe('画面からの操作', () => {
  it('サイト管理者は、すぐに保存して一覧で確かめられる', async () => {
    const siteAdmin = await createTestUser('site_admin')
    const now = new Date()
    expect(await getBackupOverview(siteAdmin, now)).toEqual({ entries: [], auto: 'waiting' })
    const taken = await takeBackupNow(siteAdmin, now)
    const { entries, auto } = await getBackupOverview(siteAdmin, now)
    expect(entries.map((entry) => [entry.key, entry.kind, entry.size])).toEqual([[taken.key, 'manual', taken.size]])
    expect(auto).toBe('waiting')
    expect(notice).not.toHaveBeenCalled()
  })

  it.each(['admin', 'member'] as const)('%s は、保存も一覧もできない', async (role) => {
    const actor = await createTestUser(role)
    await expect(takeBackupNow(actor, new Date())).rejects.toThrow(ForbiddenError)
    await expect(getBackupOverview(actor, new Date())).rejects.toThrow(ForbiddenError)
    expect(stored.size).toBe(0)
  })
})
