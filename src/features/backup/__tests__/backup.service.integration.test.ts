import { gunzipSync } from 'node:zlib'
import { S3ServiceException } from '@aws-sdk/client-s3'
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { sendNotice } from '@/lib/notifications'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { restoreBackup } from '../../../../scripts/lib/restore-backup.js'
import { getBackupOverview, runScheduledBackup, takeBackupNow } from '../backup.service'

// 保存先（R2）だけを代役にする。データベースと自分のコードは本物を使う
const stored = new Map<string, Uint8Array>()
let failPut: Error | null = null
let puts = 0
let failCreate: (() => never) | null = null
let bucketExists = true
let videoBucket = 'public-videos'
const named = (name: string) => Object.assign(new Error(name), { name })
jest.mock('@/lib/r2', () => ({
  get R2_BUCKET_NAME() {
    return videoBucket
  },
  r2Client: {
    send: async (command: { constructor: { name: string }; input: { Bucket: string; Key: string; Body?: Uint8Array; Prefix?: string } }) => {
      const { Bucket, Key, Body, Prefix } = command.input
      if (Bucket !== 'keion-backup') throw new Error(`想定外のバケット: ${Bucket}`)
      if (command.constructor.name === 'CreateBucketCommand') {
        if (failCreate) failCreate()
        bucketExists = true
        return {}
      }
      if (!bucketExists) throw named('NoSuchBucket')
      switch (command.constructor.name) {
        case 'PutObjectCommand':
          puts++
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

const clearMarks = () => prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'backup-' } } })

beforeEach(async () => {
  stored.clear()
  failPut = null
  puts = 0
  failCreate = null
  bucketExists = true
  videoBucket = 'public-videos'
  await clearMarks()
  notice.mockClear()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())
afterAll(async () => {
  await clearMarks()
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('自動バックアップ', () => {
  it('短い間だけ使うものと使っていない鍵以外の、全部のテーブルが入る', async () => {
    const { key } = (await runScheduledBackup(new Date()))!
    const names = JSON.parse(contentOf(key)).tables.map((table: { name: string }) => table.name)
    const all = await prisma.$queryRaw<{ name: string }[]>`SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public'`
    const skipped = ['Account', 'PushDevice', 'RateLimit', 'Session', 'VerificationToken', 'YouTubeConnection']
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

    const { key } = (await runScheduledBackup(new Date()))!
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
    const { key } = (await runScheduledBackup(new Date()))!
    await prisma.activitySchedule.delete({ where: { id: schedule.id } })
    await prisma.user.delete({ where: { id: left.id } })

    const { tables, missingUsers } = await restoreBackup(prisma, contentOf(key), { apply: true })
    expect(missingUsers).toContainEqual({ name: '退会した人', role: 'admin', restored: false })
    expect(await prisma.user.findUnique({ where: { id: left.id } })).toBeNull()
    // 作った人が必須の報告は戻さず、作った人が空でもよい予定は、空にして戻す
    expect(await prisma.post.findUnique({ where: { id: post.id } })).toBeNull()
    expect(tables.find((row) => row.table === 'Post')?.note).toContain('参照先')
    expect(tables.find((row) => row.table === 'ActivitySchedule')?.note).toContain('空にして戻す')
    // 作った人が空なので、あとの片付け（cleanUpTestData）では消えない
    expect(await prisma.activitySchedule.delete({ where: { id: schedule.id } })).toMatchObject({ title: '作った人のいない予定', userId: null })

    // テーブルを絞っていても、メンバーは頼まれたとおりに戻す
    const again = await restoreBackup(prisma, contentOf(key), { apply: true, withUsers: true, only: ['Post'] })
    expect(again.missingUsers).toContainEqual({ name: '退会した人', role: 'admin', restored: true })
    expect(await prisma.user.findUniqueOrThrow({ where: { id: left.id } })).toMatchObject({ name: '退会した人', role: 'admin' })
    expect(await prisma.post.findUnique({ where: { id: post.id } })).not.toBeNull()
  })

  it('同じメールアドレスで登録し直した人は、戻したことにしない', async () => {
    const before = await createTestUser('member', { name: '登録し直した人' })
    const { key } = (await runScheduledBackup(new Date()))!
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
    const { key } = (await runScheduledBackup(new Date()))!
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
    const { key } = (await runScheduledBackup(new Date()))!
    await prisma.post.delete({ where: { id: post.id } })
    await expect(restoreBackup(prisma, contentOf(key), { apply: true, only: ['Posts'] })).rejects.toThrow('Posts')
    await restoreBackup(prisma, contentOf(key), { apply: true, only: ['Post'] })
    expect(await prisma.post.findUniqueOrThrow({ where: { id: post.id }, include: { likes: true } })).toMatchObject({ title: '戻す報告', likes: [] })
  })

  it('控えにだけある列は、戻せないことを知らせる', async () => {
    const member = await createTestUser('member')
    const post = await prisma.post.create({ data: { title: '列の違い', content: '本文', userId: member.id } })
    const { key } = (await runScheduledBackup(new Date()))!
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

describe('保存先のバケット', () => {
  it('まだ無ければ、はじめて保存するときに作る。それまでの一覧は空', async () => {
    bucketExists = false
    const siteAdmin = await createTestUser('site_admin')
    expect((await getBackupOverview(siteAdmin, new Date())).entries).toEqual([])
    const { key } = await takeBackupNow(siteAdmin, new Date())
    expect([...stored.keys()]).toEqual([key])
  })

  it('同時に動いた別の保存が先に作っていても、保存できる', async () => {
    bucketExists = false
    const siteAdmin = await createTestUser('site_admin')
    const conflict = new S3ServiceException({ name: 'BucketConflict', $fault: 'client', $metadata: { httpStatusCode: 409 } })
    failCreate = () => {
      bucketExists = true
      throw conflict
    }
    const { key } = await takeBackupNow(siteAdmin, new Date())
    expect([...stored.keys()]).toEqual([key])
  })

  it('API トークンに作る許可が無ければ、直し方の分かる文面で失敗する', async () => {
    bucketExists = false
    failCreate = () => {
      throw named('AccessDenied')
    }
    const siteAdmin = await createTestUser('site_admin')
    await expect(takeBackupNow(siteAdmin, new Date())).rejects.toThrow('バケット「keion-backup」を使う権限がありません')
  })
})

describe('だれでも呼べる受け口から、何度も呼ばれたとき', () => {
  /** 日本時間 12月27日の朝4時（定時実行の時刻）から、n 時間あと */
  const at = (hours: number) => new Date(Date.UTC(2026, 11, 26, 19) + hours * 3_600_000)

  it('保存は、日本時間の1日に1つ。日付が変われば、また保存する', async () => {
    expect(await runScheduledBackup(at(0))).not.toBeNull()
    for (const hours of [0.01, 10, 19.9]) expect(await runScheduledBackup(at(hours))).toBeNull()
    expect(puts).toBe(1)
    expect(await runScheduledBackup(at(20.1))).not.toBeNull()
    expect(await runScheduledBackup(at(24))).toBeNull()
    expect(await runScheduledBackup(at(48))).not.toBeNull()
    expect(stored.size).toBe(3)
  })

  it('朝に失敗して日中に保存できた日の、次の朝も保存する', async () => {
    failPut = named('AccessDenied')
    await expect(runScheduledBackup(at(0.5))).rejects.toThrow('API トークン')
    failPut = null
    expect(await runScheduledBackup(at(6))).not.toBeNull()
    expect(await runScheduledBackup(at(24))).not.toBeNull()
  })

  it('同時に呼ばれても3つまで。保存できているのに「失敗」と知らせない。次の朝の分にも影響しない', async () => {
    await createTestUser('site_admin', { emailNotifications: true })
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => runScheduledBackup(at(0.6))))
    expect(results.filter((result) => result.status === 'fulfilled' && result.value !== null).length).toBeGreaterThanOrEqual(1)
    expect(puts).toBeLessThanOrEqual(3)
    expect(notice).not.toHaveBeenCalled()
    expect(await runScheduledBackup(at(24))).not.toBeNull()
  })

  it('「今すぐ保存」をした日も、自動の分は保存する', async () => {
    await takeBackupNow(await createTestUser('site_admin'), at(-1))
    expect(await runScheduledBackup(at(0))).not.toBeNull()
  })

  it('失敗が続いても、試すのは1時間に3回、メールは1日1通まで。夜中に使い切られても、朝の定時実行は試す', async () => {
    await createTestUser('site_admin', { emailNotifications: true })
    const midnight = at(-3.9)
    failPut = named('AccessDenied')
    for (let i = 0; i < 3; i++) await expect(runScheduledBackup(midnight)).rejects.toThrow('API トークン')
    // 「保存済み」と取り違えないように、止めている間も失敗として返す
    await expect(runScheduledBackup(midnight)).rejects.toThrow('上限に達しました')
    expect(puts).toBe(3)
    await expect(runScheduledBackup(at(0))).rejects.toThrow('API トークン')
    expect(notice).toHaveBeenCalledTimes(1)
    failPut = null
    expect(await runScheduledBackup(at(0.1))).not.toBeNull()
  })
})

describe('確認用のサイト（Vercel のプレビュー）', () => {
  const before = process.env.VERCEL_ENV
  afterEach(() => {
    if (before === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = before
  })

  it('本番の保存先には、何も書かない。本番の回数や知らせにも影響しない', async () => {
    process.env.VERCEL_ENV = 'preview'
    expect(await runScheduledBackup(new Date())).toBeNull()
    await expect(takeBackupNow(await createTestUser('site_admin'), new Date())).rejects.toThrow('本番のサイトでだけ')
    expect(stored.size).toBe(0)
    expect(notice).not.toHaveBeenCalled()
    expect(await prisma.rateLimit.count({ where: { key: { startsWith: 'backup-' } } })).toBe(0)

    process.env.VERCEL_ENV = 'production'
    expect(await runScheduledBackup(new Date())).not.toBeNull()
  })
})

describe('失敗したとき', () => {
  it('サイト管理者にだけ知らせて、失敗として終わる', async () => {
    const siteAdmin = await createTestUser('site_admin', { emailNotifications: true })
    const admin = await createTestUser('admin', { emailNotifications: true })
    const quiet = await createTestUser('site_admin', { emailNotifications: false })
    failPut = named('AccessDenied')
    await expect(runScheduledBackup(new Date())).rejects.toThrow('API トークン')
    expect(notice).toHaveBeenCalledTimes(1)
    const emails = notice.mock.calls[0][0].map((recipient) => recipient.email)
    expect(emails).toContain(siteAdmin.email)
    expect(emails).not.toContain(admin.email)
    expect(emails).not.toContain(quiet.email)
  })

  it('動画のバケット（公開）が、バックアップと同じ名前なら、保存しない', async () => {
    videoBucket = 'keion-backup'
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
