// 保存先の動画を YouTube へ移す手順（送る・入れ替える・元の動画を消す）を、DB をまたいで確かめる。
import { randomBytes } from 'node:crypto'
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { videoPublicBase } from '@/lib/storage-urls'
import { deleteVideoObject, findVideoObjectSize, readVideoRange } from '@/lib/video-storage'
import { YouTubeApiError, deleteVideo, exchangeCode, getOwnChannel, getUploadState, getVideos, refreshAccessToken, sendChunk, startUpload, uploadEndpoints, type RemoteVideo, type UploadState } from '@/lib/youtube-api'
import { CHUNK_BYTES } from '@/features/youtube/youtube-move.service'
import { finishConnection } from '@/features/youtube/youtube-connection.service'
import { SITE_TAG, watchUrl } from '@/features/youtube/youtube.logic'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { deleteMovedOriginals, listMovableVideos, movePostVideo, switchMovedVideosAsAdmin, switchMovedVideosDaily } from '../post-video-move.service'
import { deleteUnusedYouTubeVideo, listYouTubeVideos } from '../post-videos.service'
import { cleanUpPostMedia, deletePostAsAdmin, syncPostVideoTexts } from '../posts.service'

// YouTube にも保存先にも出ていかない（何を頼んだかだけを確かめる）
jest.mock('@/lib/youtube-api', () => ({
  ...jest.requireActual('@/lib/youtube-api'),
  exchangeCode: jest.fn(),
  refreshAccessToken: jest.fn(),
  getOwnChannel: jest.fn(),
  getVideos: jest.fn(),
  listRecentUploads: jest.fn(async () => []),
  updateVideoText: jest.fn(async () => undefined),
  deleteVideo: jest.fn(async () => undefined),
  startUpload: jest.fn(),
  getUploadState: jest.fn(),
  sendChunk: jest.fn(),
}))
jest.mock('@/lib/video-storage', () => ({
  ...jest.requireActual('@/lib/video-storage'),
  deleteVideoObject: jest.fn(async () => undefined),
  findVideoObjectSize: jest.fn(),
  readVideoRange: jest.fn(),
}))
const { updateVideoText } = jest.requireMock('@/lib/youtube-api') as { updateVideoText: jest.Mock }

const CHANNEL = 'UCtest'
const NOW = new Date('2026-12-26T03:00:00Z')
const SIZE = CHUNK_BYTES * 2 + 5
const UPLOAD_URL = `${uploadEndpoints()[0]}?uploadType=resumable&upload_id=test`
const newId = () => `it-${randomBytes(4).toString('hex')}`
const keyOf = (url: string) => url.slice(videoPublicBase()!.length + 1)
const deletedKeys = () => jest.mocked(deleteVideoObject).mock.calls.map(([key]) => key)

const newVideoUrl = () => `${videoPublicBase()}/videos/1766620800000-${randomBytes(6).toString('hex')}.mov`
const createPost = (userId: string, videoUrls: string[], over: { title?: string; status?: string; youtubeUrls?: string[] } = {}) =>
  prisma.post.create({ data: { title: '9月練習', content: '', status: 'published', userId, videoUrls, ...over }, select: { id: true } })
const mediaOf = (id: string) => prisma.post.findUniqueOrThrow({ where: { id }, select: { videoUrls: true, youtubeUrls: true } })

/** 移し終えて、まだ報告を入れ替えていない動画 */
async function moved(sourceUrl: string, over: { createdAt?: Date } = {}): Promise<string> {
  const id = newId()
  await prisma.youTubeVideo.create({ data: { id, channelId: CHANNEL, title: '9月練習', sourceUrl, createdAt: NOW, ...over } })
  return id
}
/** YouTube での状態。書いていない動画は、再生できる */
const setRemote = (states: Record<string, Partial<RemoteVideo> | null>) =>
  jest.mocked(getVideos).mockImplementation(async (_token, ids) =>
    ids.flatMap((id) => (states[id] === null ? [] : [{ id, channelId: CHANNEL, title: '', tags: [SITE_TAG], publishedAt: null, uploadStatus: 'processed', reason: null, duration: 'PT1M', blockedIn: [], allowedIn: null, ...states[id] }]))
  )

async function connect() {
  const siteAdmin = await createTestUser('site_admin')
  await expect(finishConnection(siteAdmin, 'code', NOW)).resolves.toBe('connected')
  return siteAdmin
}

/** 受け取った分だけ進む YouTube の受け口 */
function acceptUploads(videoId: string, from = 0): void {
  let received = from
  const state = (): UploadState => (received >= SIZE ? { state: 'done', videoId } : { state: 'sending', next: received })
  jest.mocked(getUploadState).mockImplementation(async () => state())
  jest.mocked(sendChunk).mockImplementation(async (_url, { start, body }) => {
    expect(start).toBe(received)
    received += body.byteLength
    return state()
  })
}

beforeEach(async () => {
  jest.clearAllMocks()
  jest.mocked(exchangeCode).mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh-value', scopes: ['https://www.googleapis.com/auth/youtube.force-ssl'] })
  jest.mocked(refreshAccessToken).mockResolvedValue('access')
  jest.mocked(getOwnChannel).mockResolvedValue({ id: CHANNEL, title: '結合テストのチャンネル', uploadsPlaylistId: null })
  jest.mocked(startUpload).mockResolvedValue(UPLOAD_URL)
  jest.mocked(findVideoObjectSize).mockResolvedValue(SIZE)
  jest.mocked(readVideoRange).mockImplementation(async (_key, start, end) => new Uint8Array(end - start))
  setRemote({})
  await prisma.youTubeConnection.deleteMany()
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'youtube-switch:' } } })
})
afterEach(async () => {
  await prisma.youTubeVideo.deleteMany({ where: { id: { startsWith: 'it-' } } })
})
afterAll(async () => {
  await prisma.youTubeConnection.deleteMany()
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('保存先から YouTube へ送る', () => {
  it('管理者だけができる。報告に付いていない動画・保存先に無い動画・よそへの送信は断る', async () => {
    const [member, admin] = [await createTestUser('member'), await connect()]
    const url = newVideoUrl()
    await expect(listMovableVideos(member)).rejects.toThrow(ForbiddenError)
    await expect(movePostVideo(member, url, null)).rejects.toThrow(ForbiddenError)
    await expect(switchMovedVideosAsAdmin(member, NOW)).rejects.toThrow(ForbiddenError)
    await expect(deleteMovedOriginals(member)).rejects.toThrow(ForbiddenError)

    await expect(movePostVideo(admin, url, null)).rejects.toThrow('どの活動報告にも付いていません')
    await createPost(admin.id, [url])
    await expect(movePostVideo(admin, url, 'http://169.254.169.254/?upload_id=1')).rejects.toThrow(ValidationError)
    jest.mocked(findVideoObjectSize).mockResolvedValueOnce(null)
    await expect(movePostVideo(admin, url, null)).rejects.toThrow('保存先に見つかりません')
    expect(startUpload).not.toHaveBeenCalled()
    expect(getUploadState).not.toHaveBeenCalled()
  })

  it('確認用のサイトでは動かない', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    await createPost(admin.id, [url])
    await moved(url)
    const before = process.env.VERCEL_ENV
    try {
      process.env.VERCEL_ENV = 'preview'
      await expect(movePostVideo(admin, url, null)).rejects.toThrow('確認用のサイト')
      await expect(switchMovedVideosAsAdmin(admin, NOW)).rejects.toThrow('確認用のサイト')
      await expect(deleteMovedOriginals(admin)).rejects.toThrow('確認用のサイト')
      await switchMovedVideosDaily(NOW)
      expect(getVideos).not.toHaveBeenCalled()
    } finally {
      if (before === undefined) delete process.env.VERCEL_ENV
      else process.env.VERCEL_ENV = before
    }
  })

  it('途中まで届いていれば続きから送り、終わったら記録する。報告の動画はまだ変えない', async () => {
    const admin = await connect()
    const [first, url] = [newVideoUrl(), newVideoUrl()]
    const { id: postId } = await createPost(admin.id, [first, url])
    await expect(movePostVideo(admin, url, null)).resolves.toEqual({ state: 'sending', uploadUrl: UPLOAD_URL, sent: 0, size: SIZE })
    // 題名は、入れ替えたあとに付くものと同じ
    expect(jest.mocked(startUpload).mock.calls[0][1]).toMatchObject({ size: SIZE, type: 'video/quicktime', text: { title: '9月練習 2', description: expect.stringContaining(`/posts/${postId}`) } })

    const videoId = newId()
    acceptUploads(videoId, CHUNK_BYTES)
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'done' })
    expect(jest.mocked(readVideoRange).mock.calls).toEqual([
      [keyOf(url), CHUNK_BYTES, CHUNK_BYTES * 2],
      [keyOf(url), CHUNK_BYTES * 2, SIZE],
    ])
    expect(await prisma.youTubeVideo.findUnique({ where: { id: videoId } })).toMatchObject({ sourceUrl: url, title: '9月練習 2', channelId: CHANNEL })
    expect(await mediaOf(postId)).toEqual({ videoUrls: [first, url], youtubeUrls: [] })

    // 応答が届かずにもう一度来ても、送り直さない
    jest.mocked(getUploadState).mockClear()
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'done' })
    expect(getUploadState).not.toHaveBeenCalled()
    expect((await listMovableVideos(admin)).filter((video) => [first, url].includes(video.url)).map((video) => video.url)).toEqual([first])
  })

  it('「動画の管理」が先に見つけて記録していても、元の動画との対応を付ける', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    await createPost(admin.id, [url])
    const videoId = newId()
    await prisma.youTubeVideo.create({ data: { id: videoId, channelId: CHANNEL, title: '9月練習' } })
    acceptUploads(videoId, SIZE)
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'done' })
    expect((await prisma.youTubeVideo.findUniqueOrThrow({ where: { id: videoId } })).sourceUrl).toBe(url)
  })

  it('下書きの題名は YouTube に出さない', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    await createPost(admin.id, [url], { title: 'まだ秘密のライブ', status: 'draft' })
    await movePostVideo(admin, url, null)
    expect(JSON.stringify(jest.mocked(startUpload).mock.calls[0][1])).not.toContain('秘密')
  })

  it('期限切れは送り直させ、断られたら番号を見せる。一時的な不調は、画面がやり直せる失敗にする', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    await createPost(admin.id, [url])
    jest.mocked(getUploadState).mockResolvedValueOnce({ state: 'gone' })
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'gone' })
    for (const status of [401, 403]) {
      jest.mocked(getUploadState).mockRejectedValueOnce(new YouTubeApiError(status, 'forbidden'))
      await expect(movePostVideo(admin, url, UPLOAD_URL)).rejects.toThrow(`${status} forbidden`)
    }
    jest.mocked(getUploadState).mockRejectedValueOnce(new YouTubeApiError(403, 'uploadLimitExceeded'))
    await expect(movePostVideo(admin, url, UPLOAD_URL)).rejects.toThrow('1日の上限')
    // 前の回の送信と重なって、位置がずれたとき
    for (const status of [400, 503]) {
      jest.mocked(getUploadState).mockRejectedValueOnce(new YouTubeApiError(status, 'unknown'))
      await expect(movePostVideo(admin, url, UPLOAD_URL)).rejects.toThrow(YouTubeApiError)
    }
  })
})

describe('報告の動画を入れ替える', () => {
  it('同じ報告に処理中のものがあれば待ち、終わったら順番を保って入れ替える。題名は付け直さない', async () => {
    const admin = await connect()
    const urls = [newVideoUrl(), newVideoUrl(), newVideoUrl()]
    const pasted = 'https://youtu.be/dQw4w9WgXcQ'
    const { id: postId } = await createPost(admin.id, urls, { youtubeUrls: [pasted] })
    const second = await moved(urls[1])
    const firstId = await moved(urls[0])
    setRemote({ [firstId]: { uploadStatus: 'uploaded' } })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ switched: 0, waiting: 2 })
    expect((await mediaOf(postId)).videoUrls).toEqual(urls)

    setRemote({})
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ switched: 2, waiting: 0 })
    // まだ移していない3本目は、元のまま
    expect(await mediaOf(postId)).toEqual({ videoUrls: [urls[2]], youtubeUrls: [pasted, watchUrl(firstId), watchUrl(second)] })
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })

  it('送るときに付けた題名は、入れ替えたあとも変わらない', async () => {
    const admin = await connect()
    const urls = [newVideoUrl(), newVideoUrl()]
    const { id: postId } = await createPost(admin.id, urls)
    for (const url of urls) {
      await movePostVideo(admin, url, null)
      acceptUploads(newId())
      await movePostVideo(admin, url, UPLOAD_URL)
      // 1本目を入れ替えたあとに2本目を送っても、番号はそろう
      await switchMovedVideosAsAdmin(admin, NOW)
    }
    expect((await mediaOf(postId)).youtubeUrls).toHaveLength(2)
    await syncPostVideoTexts(postId)
    expect(updateVideoText).not.toHaveBeenCalled()
  })

  it('止められた動画は元のまま残し、待ち続けない。上げた直後で見つからない間は待つ', async () => {
    const admin = await connect()
    const [blocked, fine, late] = [newVideoUrl(), newVideoUrl(), newVideoUrl()]
    const { id: postId } = await createPost(admin.id, [blocked, fine])
    const { id: latePost } = await createPost(admin.id, [late])
    const [blockedId, fineId, lateId] = [await moved(blocked), await moved(fine), await moved(late)]
    setRemote({ [blockedId]: { uploadStatus: 'rejected', reason: 'claim' }, [lateId]: null })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ switched: 1, waiting: 1 })
    expect(await mediaOf(postId)).toEqual({ videoUrls: [blocked], youtubeUrls: [watchUrl(fineId)] })
    expect((await mediaOf(latePost)).videoUrls).toEqual([late])

    const { videos } = await listYouTubeVideos(admin)
    expect(videos.find((video) => video.id === blockedId)).toMatchObject({ post: null, replaces: { id: postId }, condition: { state: 'blocked' } })
    // 止められた動画は、YouTube から消せる。報告で使っている元の動画は消えない
    await deleteUnusedYouTubeVideo(admin, blockedId)
    expect(deleteVideo).toHaveBeenCalledWith('access', blockedId)
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })

  it('その間にほかの人が報告を保存していたら、何も変えずに次へ回す', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    const { id: postId } = await createPost(admin.id, [url])
    await moved(url)
    jest.mocked(getVideos).mockImplementationOnce(async (_token, ids) => {
      await prisma.post.update({ where: { id: postId }, data: { content: '書き足した' } })
      return ids.map((id) => ({ id, channelId: CHANNEL, title: '', tags: [SITE_TAG], publishedAt: null, uploadStatus: 'processed', reason: null, duration: '', blockedIn: [], allowedIn: null }))
    })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ switched: 0, waiting: 1 })
    expect((await mediaOf(postId)).videoUrls).toEqual([url])
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ switched: 1, waiting: 0 })
  })

  it('毎朝の処理でも入れ替える。同じ日に何度呼ばれても1回だけ', async () => {
    const admin = await connect()
    const [url, later] = [newVideoUrl(), newVideoUrl()]
    const { id: postId } = await createPost(admin.id, [url])
    await moved(url)
    await switchMovedVideosDaily(NOW)
    expect((await mediaOf(postId)).videoUrls).toEqual([])
    const { id: laterPost } = await createPost(admin.id, [later])
    await moved(later)
    await switchMovedVideosDaily(NOW)
    expect((await mediaOf(laterPost)).videoUrls).toEqual([later])
  })
})

describe('元の動画を片付ける', () => {
  it('入れ替わって、YouTube で再生できるものだけを消す。消せなかった分は、もう一度消せる', async () => {
    const admin = await connect()
    const [fine, stuck, blocked, unswitched] = [newVideoUrl(), newVideoUrl(), newVideoUrl(), newVideoUrl()]
    const [fineId, stuckId, blockedId] = [await moved(fine), await moved(stuck), await moved(blocked)]
    await moved(unswitched)
    await createPost(admin.id, [unswitched], { youtubeUrls: [fineId, stuckId, blockedId].map(watchUrl) })
    setRemote({ [blockedId]: { blockedIn: ['JP'] } })
    jest.mocked(deleteVideoObject).mockImplementation(async (key) => {
      if (key === keyOf(stuck)) throw new Error('timeout')
    })
    await expect(deleteMovedOriginals(admin)).rejects.toThrow('もう一度押してください')
    expect(deletedKeys()).toEqual(expect.arrayContaining([keyOf(fine)]))
    expect(deletedKeys()).not.toEqual(expect.arrayContaining([keyOf(blocked)]))
    expect(deletedKeys()).not.toEqual(expect.arrayContaining([keyOf(unswitched)]))

    jest.mocked(deleteVideoObject).mockReset()
    await deleteMovedOriginals(admin)
    expect(deletedKeys()).toContain(keyOf(stuck))
    expect(deletedKeys()).not.toContain(keyOf(fine))
    await expect(deleteMovedOriginals(admin)).rejects.toThrow('消せる元の動画はありません')
  })

  it('報告を消すと、YouTube の動画と元の動画の両方が消える。入れ替える前でも残さない', async () => {
    const admin = await connect()
    const [switched, pending] = [newVideoUrl(), newVideoUrl()]
    const [switchedId, pendingId] = [await moved(switched), await moved(pending)]
    const { id } = await createPost(admin.id, [pending], { youtubeUrls: [watchUrl(switchedId)] })
    const { removedMedia } = await deletePostAsAdmin(admin, id)
    await cleanUpPostMedia(removedMedia)
    expect(jest.mocked(deleteVideo).mock.calls.map(([, videoId]) => videoId).sort()).toEqual([switchedId, pendingId].sort())
    expect(deletedKeys()).toEqual(expect.arrayContaining([keyOf(switched), keyOf(pending)]))
    expect(await prisma.youTubeVideo.count({ where: { id: { in: [switchedId, pendingId] } } })).toBe(0)
  })

  it('YouTube で消された動画を一覧から外しても、最後の1つになった元の動画は消さない', async () => {
    const admin = await connect()
    const id = await moved(newVideoUrl())
    setRemote({ [id]: null })
    await deleteUnusedYouTubeVideo(admin, id, true)
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })
})
