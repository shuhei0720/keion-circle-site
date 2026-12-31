// YouTube に上げた動画を、活動報告に合わせて片付ける・題名をそろえる手順を、DB をまたいで確かめる。
import { randomBytes } from 'node:crypto'
import { ForbiddenError, NotReadyError, ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { sendNotice } from '@/lib/notifications'
import { YouTubeApiError, YouTubeDisconnectedError, deleteVideo, exchangeCode, getOwnChannel, getVideos, listRecentUploads, refreshAccessToken, revokeToken, startUpload, updateVideoText, type RemoteVideo } from '@/lib/youtube-api'
import { dumpTables } from '@/features/backup/backup.repository'
import { SITE_TAG, watchUrl } from '@/features/youtube/youtube.logic'
import { beginConnection, disconnectYouTube, finishConnection, keepYouTubeConnection, youtubeState } from '@/features/youtube/youtube-connection.service'
import { checkYouTubeUpload, registerYouTubeVideo, startYouTubeUpload } from '@/features/youtube/youtube.service'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { deleteUnusedYouTubeVideo, listYouTubeVideos } from '../post-videos.service'
import { cleanUpPostMedia, deletePostAsAdmin, discardUnsavedMedia, listPostEntries, syncPostVideos, updatePostAsAdmin } from '../posts.service'

// YouTube には出ていかない（どの動画に何を頼んだかだけを確かめる）
jest.mock('@/lib/youtube-api', () => ({
  ...jest.requireActual('@/lib/youtube-api'),
  exchangeCode: jest.fn(),
  refreshAccessToken: jest.fn(),
  revokeToken: jest.fn(async () => undefined),
  getOwnChannel: jest.fn(),
  getVideos: jest.fn(),
  listRecentUploads: jest.fn(async () => []),
  updateVideoText: jest.fn(async () => undefined),
  deleteVideo: jest.fn(async () => undefined),
  startUpload: jest.fn(async () => 'upload-url'),
}))
jest.mock('@/lib/notifications', () => ({ ...jest.requireActual('@/lib/notifications'), sendNotice: jest.fn() }))

const CHANNEL = 'UCtest'
const NOW = new Date('2026-12-26T03:00:00Z')
const SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl'
const newId = () => `it-${randomBytes(4).toString('hex')}`
const deletedIds = () => jest.mocked(deleteVideo).mock.calls.map(([, id]) => id)

const remote = (id: string, over: Partial<RemoteVideo> = {}): RemoteVideo => ({
  id, channelId: CHANNEL, title: 'IMG_0001', tags: [SITE_TAG], publishedAt: '2026-12-25T00:00:00Z', uploadStatus: 'processed', privacy: 'unlisted', reason: null, duration: 'PT1M', blockedIn: [], allowedIn: null, ...over,
})

async function connect() {
  const siteAdmin = await createTestUser('site_admin')
  await expect(finishConnection(siteAdmin, 'code', NOW)).resolves.toBe('connected')
  return siteAdmin
}
async function recorded(over: { channelId?: string } = {}): Promise<string> {
  const id = newId()
  await prisma.youTubeVideo.create({ data: { id, channelId: CHANNEL, title: 'IMG_0001', ...over } })
  return id
}
const createPost = (userId: string, youtubeUrls: string[], title = '結合テストの報告', status = 'published') =>
  prisma.post.create({ data: { title, content: '', status, userId, youtubeUrls }, select: { id: true, updatedAt: true } })
const input = (youtubeUrls: string[], title = '結合テストの報告') => ({ title, content: '', youtubeUrls, videoUrls: [], images: [], participantIds: [], status: 'published' })

beforeEach(async () => {
  jest.clearAllMocks()
  jest.mocked(exchangeCode).mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh-value', scopes: [SCOPE] })
  jest.mocked(refreshAccessToken).mockResolvedValue('access')
  jest.mocked(getOwnChannel).mockResolvedValue({ id: CHANNEL, title: '結合テストのチャンネル', uploadsPlaylistId: 'UU', longUploads: 'allowed' })
  jest.mocked(getVideos).mockImplementation(async (_token, ids) => ids.map((id) => remote(id)))
  jest.mocked(listRecentUploads).mockResolvedValue([])
  jest.mocked(deleteVideo).mockResolvedValue(undefined)
  jest.mocked(updateVideoText).mockResolvedValue(undefined)
  jest.mocked(sendNotice).mockResolvedValue({ sent: 1, failed: [] })
  await prisma.youTubeConnection.deleteMany()
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'youtube-keep:' } }, { key: { startsWith: 'youtube-expired:' } }] } })
})
afterAll(async () => {
  await prisma.youTubeConnection.deleteMany()
  await prisma.youTubeVideo.deleteMany({ where: { id: { startsWith: 'it-' } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('YouTube とつなぐ', () => {
  it('サイト管理者だけがつなげる。鍵は読めない形で保存し、バックアップには入れない', async () => {
    const admin = await createTestUser('admin')
    expect(() => beginConnection(admin)).toThrow(ForbiddenError)
    await expect(finishConnection(admin, 'code', NOW)).rejects.toThrow(ForbiddenError)
    await expect(disconnectYouTube(admin)).rejects.toThrow(ForbiddenError)

    await connect()
    expect(await youtubeState()).toBe('ready')
    const row = await prisma.youTubeConnection.findFirstOrThrow()
    expect(JSON.stringify(row)).not.toContain('refresh-value')
    const names = (await dumpTables()).map((table) => table.name)
    expect(names).toContain('YouTubeVideo')
    expect(names).not.toContain('YouTubeConnection')
  })

  it('権限のチェックが外れている・チャンネルが無い・API が無効のときは、つながずに理由を返す', async () => {
    const siteAdmin = await createTestUser('site_admin')
    jest.mocked(exchangeCode).mockResolvedValueOnce({ accessToken: 'a', refreshToken: 'r', scopes: ['openid'] })
    await expect(finishConnection(siteAdmin, 'code', NOW)).resolves.toBe('scope')
    jest.mocked(getOwnChannel).mockResolvedValueOnce(null)
    await expect(finishConnection(siteAdmin, 'code', NOW)).resolves.toBe('channel')
    jest.mocked(getOwnChannel).mockRejectedValueOnce(new YouTubeApiError(403, 'accessNotConfigured'))
    await expect(finishConnection(siteAdmin, 'code', NOW)).resolves.toBe('api')
    expect(await youtubeState()).toBe('none')
  })

  it('毎日の確認で鍵が切れていたら、記録してメールで知らせる。同じ日に何度呼ばれても1回だけ', async () => {
    await connect()
    await keepYouTubeConnection(NOW)
    await keepYouTubeConnection(NOW)
    expect(refreshAccessToken).toHaveBeenCalledTimes(1)
    expect(sendNotice).not.toHaveBeenCalled()

    jest.mocked(refreshAccessToken).mockRejectedValue(new YouTubeDisconnectedError('invalid_grant'))
    const day = (n: number) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000)
    const tomorrow = day(1)
    await keepYouTubeConnection(tomorrow)
    await keepYouTubeConnection(tomorrow)
    expect(await youtubeState()).toBe('expired')
    expect(sendNotice).toHaveBeenCalledTimes(1)
    // 切れたままでも、1週間はもう送らない
    await keepYouTubeConnection(day(7))
    expect(sendNotice).toHaveBeenCalledTimes(1)
    await keepYouTubeConnection(day(8))
    expect(sendNotice).toHaveBeenCalledTimes(2)
  })

  it('だれかが先に切れたと気づいていても、サイト管理者にメールで知らせる。届かなければ翌日にやり直す', async () => {
    const admin = await connect()
    jest.mocked(refreshAccessToken).mockRejectedValue(new YouTubeDisconnectedError('invalid_grant'))
    await listYouTubeVideos(admin, NOW)
    expect(await youtubeState()).toBe('expired')
    jest.mocked(sendNotice).mockResolvedValueOnce({ sent: 0, failed: ['id'] })
    await keepYouTubeConnection(NOW)
    expect(sendNotice).toHaveBeenCalledTimes(1)
    await keepYouTubeConnection(new Date(NOW.getTime() + 24 * 60 * 60 * 1000))
    expect(sendNotice).toHaveBeenCalledTimes(2)
  })

  it('確認用のサイトでは、毎日の確認も接続を切ることもできない。鍵を元に戻せなくても、データベースの接続は「切れた」にしない', async () => {
    const siteAdmin = await connect()
    const before = { vercel: process.env.VERCEL_ENV, secret: process.env.AUTH_SECRET }
    try {
      process.env.VERCEL_ENV = 'preview'
      await keepYouTubeConnection(NOW)
      expect(refreshAccessToken).not.toHaveBeenCalled()
      process.env.AUTH_SECRET = 'another-secret-value-for-preview'
      expect(await youtubeState()).toBe('expired')
      await expect(disconnectYouTube(siteAdmin)).rejects.toThrow(ValidationError)
      expect(() => beginConnection(siteAdmin)).toThrow(ValidationError)
    } finally {
      if (before.vercel === undefined) delete process.env.VERCEL_ENV
      else process.env.VERCEL_ENV = before.vercel
      if (before.secret === undefined) delete process.env.AUTH_SECRET
      else process.env.AUTH_SECRET = before.secret
    }
    expect((await prisma.youTubeConnection.findFirstOrThrow()).expiredAt).toBeNull()
    expect(await youtubeState()).toBe('ready')
    expect(beginConnection(siteAdmin).url).toContain('state=')
  })

  it('鍵を元に戻せないまま接続を切ったら、取り消していないことを記録して消す', async () => {
    const siteAdmin = await connect()
    const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined)
    const before = process.env.AUTH_SECRET
    try {
      process.env.AUTH_SECRET = 'another-secret-value-after-change'
      await disconnectYouTube(siteAdmin)
      expect(warn).toHaveBeenCalledWith('youtube.revokeSkipped', { userId: siteAdmin.id })
    } finally {
      warn.mockRestore()
      if (before === undefined) delete process.env.AUTH_SECRET
      else process.env.AUTH_SECRET = before
    }
    expect(revokeToken).not.toHaveBeenCalled()
    expect(await youtubeState()).toBe('none')
  })

  it('接続を切ると、鍵を取り消して消す。取り消しに失敗しても消し、その間につなぎ直された接続は残す', async () => {
    const siteAdmin = await connect()
    jest.mocked(revokeToken).mockRejectedValueOnce(new YouTubeApiError(503, 'revoke'))
    await disconnectYouTube(siteAdmin)
    expect(revokeToken).toHaveBeenCalledWith('refresh-value')
    expect(await youtubeState()).toBe('none')

    await finishConnection(siteAdmin, 'code', NOW)
    jest.mocked(revokeToken).mockImplementationOnce(async () => void (await finishConnection(siteAdmin, 'code', NOW)))
    await disconnectYouTube(siteAdmin)
    expect(await youtubeState()).toBe('ready')
  })
})

describe('上げた動画の記録', () => {
  it('管理者以外は、上げる・確かめる・記録するのどれもできない', async () => {
    const member = await createTestUser('member')
    await expect(startYouTubeUpload(member, { name: 'a.mp4', size: 1, type: 'video/mp4', seconds: 60 }, 'http://localhost')).rejects.toThrow(ForbiddenError)
    await expect(checkYouTubeUpload(member, 'x', 1)).rejects.toThrow(ForbiddenError)
    await expect(registerYouTubeVideo(member, 'abcdefg', NOW)).rejects.toThrow(ForbiddenError)
    await expect(listYouTubeVideos(member, NOW)).rejects.toThrow(ForbiddenError)
    await expect(deleteUnusedYouTubeVideo(member, 'abcdefg')).rejects.toThrow(ForbiddenError)
  })

  it('長い動画を上げられないチャンネルでは、送る前に断る。短い動画と、長さの分からない動画は止めない', async () => {
    const admin = await connect()
    const start = (seconds: unknown) => startYouTubeUpload(admin, { name: 'a.mp4', size: 1, type: 'video/mp4', seconds }, 'http://localhost')
    const channel = (longUploads: 'eligible' | 'disallowed') => ({ id: CHANNEL, title: '', uploadsPlaylistId: 'UU', longUploads })
    await expect(start(3600)).resolves.toEqual({ uploadUrl: 'upload-url' })
    jest.mocked(startUpload).mockClear()
    jest.mocked(getOwnChannel).mockResolvedValue(channel('eligible'))
    await expect(start(901)).rejects.toThrow('電話番号の確認が済むまで上げられません')
    expect((await listYouTubeVideos(admin, NOW)).longUploads).toBe('eligible')
    jest.mocked(getOwnChannel).mockResolvedValue(channel('disallowed'))
    await expect(start(3600)).rejects.toThrow('YouTube の制限')
    expect(startUpload).not.toHaveBeenCalled()
    jest.mocked(getOwnChannel).mockClear()
    for (const seconds of [900, null]) await expect(start(seconds)).resolves.toEqual({ uploadUrl: 'upload-url' })
    expect(getOwnChannel).not.toHaveBeenCalled()
  })

  it('つないだチャンネルに、このサイトから上げた動画だけを記録する', async () => {
    const admin = await connect()
    const [own, other, manual, late] = [newId(), newId(), newId(), newId()]
    await expect(registerYouTubeVideo(admin, own, NOW)).resolves.toEqual({ url: watchUrl(own) })
    // 応答が届かずに、もう一度来ても同じ結果
    await expect(registerYouTubeVideo(admin, own, NOW)).resolves.toEqual({ url: watchUrl(own) })
    jest.mocked(getVideos).mockResolvedValueOnce([remote(other, { channelId: 'UCother' })])
    await expect(registerYouTubeVideo(admin, other, NOW)).rejects.toThrow(ValidationError)
    jest.mocked(getVideos).mockResolvedValueOnce([remote(manual, { tags: [] })])
    await expect(registerYouTubeVideo(admin, manual, NOW)).rejects.toThrow(ValidationError)
    // 上げた直後でまだ見つからないときは、やり直せる失敗にする（ValidationError にすると、画面があきらめる）
    jest.mocked(getVideos).mockResolvedValueOnce([])
    await expect(registerYouTubeVideo(admin, late, NOW)).rejects.toThrow(NotReadyError)
    expect(await prisma.youTubeVideo.count({ where: { id: { in: [own, other, manual, late] } } })).toBe(1)
  })

  it('上げた直後に、目印のタグがまだ付いていない形で返っても、決めつけない。出そろったら記録する', async () => {
    const admin = await connect()
    const [fresh, foreign] = [newId(), newId()]
    const justNow = new Date(NOW.getTime() - 5_000).toISOString()
    // 2026-12-31 に本番で起きた形。ValidationError にすると画面があきらめて、動画が報告に付かない
    jest.mocked(getVideos).mockResolvedValueOnce([remote(fresh, { tags: [], publishedAt: justNow })])
    const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined)
    const refused = registerYouTubeVideo(admin, fresh, NOW)
    try {
      await expect(refused).rejects.toThrow(NotReadyError)
      // 本番で何が足りなかったのかを、あとから調べるための記録
      expect(warn).toHaveBeenCalledWith('youtube.notRegistered', { userId: admin.id, videoId: fresh, state: 'wait', found: true, sameChannel: true, tags: 0, publishedAt: justNow })
    } finally {
      warn.mockRestore()
    }
    // やり直しても間に合わなかったときに、画面に出る文。選び直させない
    await expect(refused).rejects.toThrow('送り終えましたが、YouTube の受け付けが終わりません。しばらくしてから「動画の管理」を開いて確かめてください。')
    expect(await prisma.youTubeVideo.count({ where: { id: fresh } })).toBe(0)
    // 画面がやり直したとき
    jest.mocked(getVideos).mockResolvedValueOnce([remote(fresh, { publishedAt: justNow })])
    await expect(registerYouTubeVideo(admin, fresh, NOW)).resolves.toEqual({ url: watchUrl(fresh) })
    expect(await prisma.youTubeVideo.findUniqueOrThrow({ where: { id: fresh } })).toMatchObject({ channelId: CHANNEL, createdById: admin.id })

    // 別のチャンネルの動画は、上げた直後でも待たずに断る。待っても、記録はしない
    jest.mocked(getVideos).mockResolvedValueOnce([remote(foreign, { channelId: 'UCother', publishedAt: justNow })])
    await expect(registerYouTubeVideo(admin, foreign, NOW)).rejects.toThrow(ValidationError)
    expect(await prisma.youTubeVideo.count({ where: { id: foreign } })).toBe(0)
  })

  it('送信用 URL 以外へは通信しない', async () => {
    const admin = await connect()

    await expect(checkYouTubeUpload(admin, 'http://169.254.169.254/?upload_id=1', 10)).rejects.toThrow(ValidationError)
  })

  it('一覧には、付いている報告と状態が出る。記録の無い動画も、このサイトから上げたものなら見つける', async () => {
    const admin = await connect()
    const [attached, lost, manual] = [await recorded(), newId(), newId()]
    const { id: postId } = await createPost(admin.id, [`https://youtu.be/${attached}`])
    jest.mocked(listRecentUploads).mockResolvedValue([lost, manual])
    jest.mocked(getVideos).mockImplementation(async (_token, ids) => ids.map((id) => remote(id, id === manual ? { tags: [] } : id === attached ? { uploadStatus: 'rejected', reason: 'claim' } : {})))

    const { videos } = await listYouTubeVideos(admin, NOW)
    expect(videos.find((video) => video.id === attached)).toMatchObject({ post: { id: postId }, condition: { state: 'blocked' } })
    expect(videos.find((video) => video.id === lost)).toMatchObject({ post: null, condition: { state: 'ready' }, duration: 60 })
    expect(videos.some((video) => video.id === manual)).toBe(false)
  })

  it('YouTube に聞けなくても、一覧は開ける', async () => {
    const admin = await connect()
    const id = await recorded()
    jest.mocked(getVideos).mockRejectedValue(new Error('timeout'))
    const { videos, problem } = await listYouTubeVideos(admin, NOW)
    expect(problem).toContain('取得できませんでした')
    expect(videos.find((video) => video.id === id)).toMatchObject({ condition: { state: 'unknown' } })
  })

  it('YouTube の上限で状態を聞けないときは、やり直しを頼まない。前につないでいたチャンネルの動画は、それでも見分ける', async () => {
    const admin = await connect()
    const [mine, old] = [await recorded(), await recorded({ channelId: 'UCold' })]
    jest.mocked(getOwnChannel).mockRejectedValueOnce(new YouTubeApiError(403, 'quotaExceeded'))
    const { videos, problem } = await listYouTubeVideos(admin, NOW)
    expect(problem).toBe('YouTube の上限で、いまは動画の状態を確かめられません。')
    expect([mine, old].map((id) => videos.find((video) => video.id === id)?.condition)).toEqual([{ state: 'unknown' }, { state: 'other-channel' }])
  })
})

describe('活動報告に合わせた片付け', () => {
  it('報告から外した動画だけを消す。URL の書き方だけを変えたもの・手で貼ったもの・ほかの報告に付いているものは残す', async () => {
    const admin = await connect()
    const [removed, rewritten, shared] = [await recorded(), await recorded(), await recorded()]
    const pasted = newId()
    const post = await createPost(admin.id, [removed, rewritten, shared, pasted].map(watchUrl))
    await createPost(admin.id, [`https://youtu.be/${shared}`])

    const { removedMedia } = await updatePostAsAdmin(admin, post.id, input([`https://youtu.be/${rewritten}`]), NOW, post.updatedAt.toISOString())
    await cleanUpPostMedia(removedMedia)
    expect(deletedIds()).toEqual([removed])
    expect(await prisma.youTubeVideo.count({ where: { id: { in: [removed, rewritten, shared] } } })).toBe(2)
  })

  it('報告を消すと、付いていた動画も消える。1本消せなくても残りは消し、消せなかった動画は記録に残す', async () => {
    const admin = await connect()
    const [stuck, gone] = [await recorded(), await recorded()]
    const post = await createPost(admin.id, [stuck, gone].map(watchUrl))
    jest.mocked(deleteVideo).mockImplementation(async (_token, id) => {
      if (id === stuck) throw new YouTubeApiError(503, 'backendError')
    })
    const { removedMedia } = await deletePostAsAdmin(admin, post.id)
    await cleanUpPostMedia(removedMedia)
    expect((await prisma.youTubeVideo.findMany({ where: { id: { in: [stuck, gone] } } })).map((video) => video.id)).toEqual([stuck])

    // 残った動画は「動画の管理」から消せる
    jest.mocked(deleteVideo).mockResolvedValue(undefined)
    await deleteUnusedYouTubeVideo(admin, stuck)
    expect(await prisma.youTubeVideo.count({ where: { id: stuck } })).toBe(0)
  })

  it('報告に付いている動画・別のチャンネルの動画・記録の無い動画は、管理画面からも片付けからも消えない', async () => {
    const admin = await connect()
    const attached = await recorded()
    const other = await recorded({ channelId: 'UCbefore' })
    await createPost(admin.id, [watchUrl(attached)])
    await expect(deleteUnusedYouTubeVideo(admin, attached)).rejects.toThrow(ValidationError)
    await expect(deleteUnusedYouTubeVideo(admin, other)).rejects.toThrow(ValidationError)
    // もう消えている動画は、消せたのと同じに扱う（返事が届かずに押し直したとき、エラーにしない）
    await expect(deleteUnusedYouTubeVideo(admin, newId())).resolves.toBeUndefined()
    // 押したときは付いていなくても、YouTube につなぐのを待つ間に報告へ付けられたら消さない
    const late = await recorded()
    jest.mocked(refreshAccessToken).mockImplementationOnce(async () => {
      await createPost(admin.id, [watchUrl(late)])
      return 'access'
    })
    await expect(deleteUnusedYouTubeVideo(admin, late)).rejects.toThrow('活動報告に付いている動画')
    await discardUnsavedMedia(admin, [attached, other, newId()].map(watchUrl))
    expect(deleteVideo).not.toHaveBeenCalled()
  })

  it('片付けを待っている間に別の報告へ付けられた動画は、消さない', async () => {
    const admin = await connect()
    const [first, moved] = [await recorded(), await recorded()]
    jest.mocked(deleteVideo).mockImplementation(async (_token, id) => {
      if (id === first) await createPost(admin.id, [watchUrl(moved)])
    })
    // どちらを先に消すかは決まっていないので、もう1本のほうを付けて確かめる
    const order = (await prisma.youTubeVideo.findMany({ where: { id: { in: [first, moved] } } })).map((video) => video.id)
    if (order[0] !== first) jest.mocked(deleteVideo).mockImplementation(async (_token, id) => void (id === moved && (await createPost(admin.id, [watchUrl(first)]))))
    await cleanUpPostMedia([first, moved].map(watchUrl))
    expect(deletedIds()).toEqual([order[0]])
    expect(await prisma.youTubeVideo.count({ where: { id: order[1] } })).toBe(1)
  })

  it('「一覧から外す」は、YouTube に無いことを確かめてから記録だけを消す。まだあれば何もしない', async () => {
    const admin = await connect()
    const id = await recorded()
    await expect(deleteUnusedYouTubeVideo(admin, id, true)).rejects.toThrow('まだある動画')
    expect(await prisma.youTubeVideo.count({ where: { id } })).toBe(1)
    jest.mocked(getVideos).mockResolvedValueOnce([])
    await deleteUnusedYouTubeVideo(admin, id, true)
    expect(await prisma.youTubeVideo.count({ where: { id } })).toBe(0)
    expect(deleteVideo).not.toHaveBeenCalled()
  })

  it('下書きの題名は YouTube に出さない。1本の題名を直せなくても、残りは直す', async () => {
    const admin = await connect()
    const [broken, fine] = [await recorded(), await recorded()]
    const draft = await createPost(admin.id, [broken, fine].map(watchUrl), 'まだ秘密のライブ', 'draft')
    await syncPostVideos(draft.id)
    expect(updateVideoText).not.toHaveBeenCalled()

    await prisma.post.update({ where: { id: draft.id }, data: { status: 'published' } })
    jest.mocked(updateVideoText).mockRejectedValueOnce(new YouTubeApiError(404, 'videoNotFound'))
    await syncPostVideos(draft.id)
    const titles = new Map((await prisma.youTubeVideo.findMany({ where: { id: { in: [broken, fine] } } })).map((video) => [video.id, video.title]))
    expect(titles.get(broken)).toBe('IMG_0001')
    expect(titles.get(fine)).toBe('まだ秘密のライブ 2')
  })

  it('写真の無い報告には、一覧に YouTube の静止画を出す', async () => {
    const admin = await createTestUser('admin')
    const video = newId()
    const { id } = await createPost(admin.id, [watchUrl(video)])
    const { items } = await listPostEntries(null)
    expect(items.find((post) => post.id === id)?.posterUrls).toEqual([expect.stringContaining(`/vi/${video}/`)])
  })

  it('題名は報告の題名にそろう（2本以上なら番号付き）。変わらなければ YouTube に頼まない。手で貼った動画は変えない', async () => {
    const admin = await connect()
    const [first, second] = [await recorded(), await recorded()]
    const post = await createPost(admin.id, [first, newId(), second].map(watchUrl), '9月練習')
    await syncPostVideos(post.id)
    expect(jest.mocked(updateVideoText).mock.calls.map(([, id, text]) => [id, text.title])).toEqual([[first, '9月練習 1'], [second, '9月練習 2']])
    expect(jest.mocked(updateVideoText).mock.calls[0][2]).toMatchObject({ description: expect.stringContaining(`/posts/${post.id}`), tags: [SITE_TAG] })
    await syncPostVideos(post.id)
    expect(updateVideoText).toHaveBeenCalledTimes(2)
  })
})
