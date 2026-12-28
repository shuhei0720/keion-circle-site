// 保存先の動画を YouTube へ移す手順（送る・入れ替える・元の動画を消す）を、DB をまたいで確かめる。
import { randomBytes } from 'node:crypto'
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { videoPublicBase } from '@/lib/storage-urls'
import { deleteVideoObject, findVideoObjectSize, readVideoRange } from '@/lib/video-storage'
import { YouTubeApiError, deleteVideo, exchangeCode, getOwnChannel, getUploadState, getVideos, refreshAccessToken, sendChunk, startUpload, updateVideoText, uploadEndpoints, type RemoteVideo, type UploadState } from '@/lib/youtube-api'
import { CHUNK_BYTES } from '@/features/youtube/youtube-move.service'
import { finishConnection } from '@/features/youtube/youtube-connection.service'
import { SITE_TAG, watchUrl } from '@/features/youtube/youtube.logic'
import { findVideoRecords } from '@/features/youtube/youtube.repository'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { deleteMovedOriginals, listMovableVideos, movePostVideo, switchMovedVideosAsAdmin, switchMovedVideosDaily } from '../post-video-move.service'
import { deleteUnusedYouTubeVideo, listYouTubeVideos } from '../post-videos.service'
import { cleanUpPostMedia, deletePostAsAdmin } from '../posts.service'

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

// 本物の DB を読む。途中にほかの人の操作を挟むときだけ差し替える
jest.mock('@/features/youtube/youtube.repository', () => {
  const actual = jest.requireActual('@/features/youtube/youtube.repository')
  return { ...actual, findVideoRecords: jest.fn(actual.findVideoRecords) }
})

const CHANNEL = 'UCtest'
const NOW = new Date('2026-12-26T03:00:00Z')
const SIZE = CHUNK_BYTES * 2 + 5
const UPLOAD_URL = `${uploadEndpoints()[0]}?uploadType=resumable&upload_id=test`
const newId = () => `it-${randomBytes(4).toString('hex')}`
const keyOf = (url: string) => url.slice(videoPublicBase()!.length + 1)
const deletedKeys = () => jest.mocked(deleteVideoObject).mock.calls.map(([key]) => key)

/** 本番の動画と同じく、以前のサイトが付けた名前（乱数が短い） */
const newVideoUrl = (ext = 'mov') => `${videoPublicBase()}/videos/1766620800000-${randomBytes(3).toString('hex')}.${ext}`
const createPost = (userId: string, videoUrls: string[], over: { title?: string; status?: string; youtubeUrls?: string[] } = {}) =>
  prisma.post.create({ data: { title: '9月練習', content: '', status: 'published', userId, videoUrls, ...over }, select: { id: true } })
/** YouTube の題名と説明を書き直した動画 */
const rewritten = () => jest.mocked(updateVideoText).mock.calls.map(([, id, text]) => ({ id, title: text.title }))
const mediaOf = (id: string) => prisma.post.findUniqueOrThrow({ where: { id }, select: { videoUrls: true, youtubeUrls: true } })
const songsOf = (postId: string) => prisma.postSong.findMany({ where: { postId }, orderBy: { startSeconds: 'desc' }, select: { title: true, videoUrl: true, startSeconds: true } })

/** 移し終えて、まだ報告を入れ替えていない動画 */
async function moved(sourceUrl: string, over: { createdAt?: Date; photoUrls?: string[] } = {}): Promise<string> {
  const id = newId()
  await prisma.youTubeVideo.create({ data: { id, channelId: CHANNEL, title: '9月練習', sourceUrl, createdAt: NOW, ...over } })
  return id
}
/** YouTube での状態。書いていない動画は、再生できる */
const setRemote = (states: Record<string, Partial<RemoteVideo> | null>) =>
  jest.mocked(getVideos).mockImplementation(async (_token, ids) =>
    ids.flatMap((id) => (states[id] === null ? [] : [{ id, channelId: CHANNEL, title: '', tags: [SITE_TAG], publishedAt: null, uploadStatus: 'processed', privacy: 'unlisted', reason: null, duration: 'PT1M', blockedIn: [], allowedIn: null, ...states[id] }]))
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
  jest.mocked(getOwnChannel).mockResolvedValue({ id: CHANNEL, title: '結合テストのチャンネル', uploadsPlaylistId: null, longUploads: 'allowed' })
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
    await expect(deleteMovedOriginals(member, [])).rejects.toThrow(ForbiddenError)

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
      await expect(deleteMovedOriginals(admin, [])).rejects.toThrow('確認用のサイト')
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

  it('別の動画を移した記録は、書き換えない', async () => {
    const admin = await connect()
    const [url, other] = [newVideoUrl(), newVideoUrl()]
    await createPost(admin.id, [url])
    const videoId = await moved(other)
    acceptUploads(videoId, SIZE)
    await expect(movePostVideo(admin, url, UPLOAD_URL)).rejects.toThrow()
    expect((await prisma.youTubeVideo.findUniqueOrThrow({ where: { id: videoId } })).sourceUrl).toBe(other)
  })

  it('同じ動画がもう移してあれば、あとから上げ終えた1本を YouTube から消して、終わったことにする', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    await createPost(admin.id, [url])
    const copy = newId()
    let first = ''
    // 送っている間に、ほかの端末が移し終える。「動画の管理」が、あとの1本も見つけて記録している
    jest.mocked(getUploadState).mockImplementationOnce(async () => {
      first = await moved(url)
      await prisma.youTubeVideo.create({ data: { id: copy, channelId: CHANNEL, title: '9月練習' } })
      return { state: 'done', videoId: copy }
    })
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'done' })
    expect(jest.mocked(deleteVideo).mock.calls.map(([, id]) => id)).toEqual([copy])
    expect(await prisma.youTubeVideo.findMany({ where: { id: { in: [first, copy] } }, select: { id: true, sourceUrl: true } })).toEqual([{ id: first, sourceUrl: url }])
  })

  /** 送っている間に、ほかの端末が url を移し終える。こちらは videoId の動画を送り終える */
  const finishLate = (url: string, videoId: string) =>
    jest.mocked(getUploadState).mockImplementationOnce(async () => {
      await moved(url)
      return { state: 'done', videoId }
    })

  it('あとの1本を消せなくても、移したことは成功のままにする', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    await createPost(admin.id, [url])
    const copy = newId()
    finishLate(url, copy)
    jest.mocked(deleteVideo).mockRejectedValueOnce(new YouTubeApiError(503, 'backendError'))
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'done' })
    expect(jest.mocked(deleteVideo).mock.calls.map(([, id]) => id)).toEqual([copy])
  })

  it('あとの1本が、報告に付いているか、別の動画を移したものなら消さない', async () => {
    const admin = await connect()
    const [url, second, other] = [newVideoUrl(), newVideoUrl(), newVideoUrl()]
    const attached = `it${randomBytes(5).toString('hex').slice(0, 9)}`
    await createPost(admin.id, [url, second], { youtubeUrls: [`https://youtu.be/${attached}`] })
    finishLate(url, attached)
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'done' })

    const movedOther = await moved(other)
    finishLate(second, movedOther)
    await expect(movePostVideo(admin, second, UPLOAD_URL)).rejects.toThrow()
    expect(await prisma.youTubeVideo.count({ where: { id: movedOther, sourceUrl: other } })).toBe(1)
    expect(deleteVideo).not.toHaveBeenCalled()
  })

  it('同じ送信用 URL を2つの画面で送っても、できた1本を消さない', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    await createPost(admin.id, [url])
    const videoId = newId()
    jest.mocked(getUploadState).mockImplementationOnce(async () => {
      await prisma.youTubeVideo.create({ data: { id: videoId, channelId: CHANNEL, title: '9月練習', sourceUrl: url } })
      return { state: 'done', videoId }
    })
    await expect(movePostVideo(admin, url, UPLOAD_URL)).resolves.toEqual({ state: 'done' })
    expect(deleteVideo).not.toHaveBeenCalled()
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
    await prisma.postSong.createMany({ data: [{ postId, title: '移す曲', videoUrl: urls[0], startSeconds: 65 }, { postId, title: '移さない曲', videoUrl: urls[2], startSeconds: 0 }] })
    const second = await moved(urls[1])
    const firstId = await moved(urls[0])
    setRemote({ [firstId]: { uploadStatus: 'uploaded' } })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ changed: 0, waiting: 2 })
    expect((await mediaOf(postId)).videoUrls).toEqual(urls)

    setRemote({})
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ changed: 2, waiting: 0 })
    // まだ移していない3本目は、元のまま
    expect(await mediaOf(postId)).toEqual({ videoUrls: [urls[2]], youtubeUrls: [pasted, watchUrl(firstId), watchUrl(second)] })
    // 動画に付けた曲も、新しい URL に付け替わる
    expect(await songsOf(postId)).toEqual([
      { title: '移す曲', videoUrl: watchUrl(firstId), startSeconds: 65 },
      { title: '移さない曲', videoUrl: urls[2], startSeconds: 0 },
    ])
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })

  it('入れ替えたあとで、YouTube の題名をいまの報告に合わせる。送ったあとで変えた題名も、順番の違う移し方も直る', async () => {
    const admin = await connect()
    const urls = [newVideoUrl(), newVideoUrl()]
    const { id: postId } = await createPost(admin.id, urls, { title: '下書きのとき', status: 'draft' })
    const ids: string[] = []
    const move = async (url: string) => {
      await movePostVideo(admin, url, null)
      ids.push(newId())
      acceptUploads(ids.at(-1)!)
      await movePostVideo(admin, url, UPLOAD_URL)
    }
    await move(urls[1])
    await prisma.post.update({ where: { id: postId }, data: { title: '9月練習', status: 'published' } })
    await switchMovedVideosAsAdmin(admin, NOW)
    expect(rewritten()).toEqual([{ id: ids[0], title: '9月練習' }])
    jest.mocked(updateVideoText).mockClear()

    await move(urls[0])
    await switchMovedVideosAsAdmin(admin, NOW)
    expect(rewritten()).toEqual([
      { id: ids[0], title: '9月練習 1' },
      { id: ids[1], title: '9月練習 2' },
    ])
  })

  it('題名を合わせられなくても、入れ替えは済ませる', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    const { id: postId } = await createPost(admin.id, [url])
    const id = await moved(url)
    jest.mocked(updateVideoText).mockRejectedValueOnce(new YouTubeApiError(503, 'unknown'))
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ changed: 1, waiting: 0 })
    expect(await mediaOf(postId)).toEqual({ videoUrls: [], youtubeUrls: [watchUrl(id)] })
  })

  it('入れ替わったあとで止められた・非公開にされた動画は、元の動画に戻す。元の動画を消したあとは、そのまま', async () => {
    const admin = await connect()
    const [claimed, hidden, fine] = [newVideoUrl(), newVideoUrl(), newVideoUrl()]
    const [claimedId, hiddenId, fineId] = [await moved(claimed), await moved(hidden), await moved(fine)]
    const goneId = newId()
    await prisma.youTubeVideo.create({ data: { id: goneId, channelId: CHANNEL, title: '9月練習' } })
    const { id: postId } = await createPost(admin.id, [], { youtubeUrls: [claimedId, fineId, hiddenId, goneId].map(watchUrl) })
    setRemote({ [claimedId]: { blockedIn: ['JP'] }, [hiddenId]: { privacy: 'private' }, [goneId]: null })
    const before = (await listYouTubeVideos(admin, NOW)).videos
    expect(before.find((video) => video.id === claimedId)?.move).toBe('broken')
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toEqual({ changed: 2, waiting: 0 })
    expect(await mediaOf(postId)).toEqual({ videoUrls: [claimed, hidden], youtubeUrls: [fineId, goneId].map(watchUrl) })
    // 止められたままなら、行ったり来たりしない。止められた動画を YouTube から消しても、元の動画は残る
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toEqual({ changed: 0, waiting: 0 })
    await deleteUnusedYouTubeVideo(admin, claimedId)
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })

  it('元の動画が保存先にもう無ければ、止められても戻さない。記録だけを外す', async () => {
    const admin = await connect()
    const [lost, kept] = [newVideoUrl(), newVideoUrl()]
    const [lostId, keptId] = [await moved(lost), await moved(kept)]
    const { id: postId } = await createPost(admin.id, [], { youtubeUrls: [lostId, keptId].map(watchUrl) })
    setRemote({ [lostId]: { blockedIn: ['JP'] }, [keptId]: { blockedIn: ['JP'] } })
    jest.mocked(findVideoObjectSize).mockImplementation(async (key) => (key === keyOf(lost) ? null : SIZE))
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toEqual({ changed: 1, waiting: 0 })
    expect(await mediaOf(postId)).toEqual({ videoUrls: [kept], youtubeUrls: [watchUrl(lostId)] })
    expect((await prisma.youTubeVideo.findUniqueOrThrow({ where: { id: lostId } })).sourceUrl).toBeNull()
    // 保存先に聞けなかったときは、無いことにしない
    jest.mocked(findVideoObjectSize).mockRejectedValue(new Error('timeout'))
    await prisma.post.update({ where: { id: postId }, data: { videoUrls: [], youtubeUrls: [watchUrl(keptId)] } })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).rejects.toThrow('timeout')
    expect((await prisma.youTubeVideo.findUniqueOrThrow({ where: { id: keptId } })).sourceUrl).toBe(kept)
  })

  it('いまつないでいるチャンネルの動画でなければ、入れ替えず、元の動画も消さない', async () => {
    const admin = await connect()
    const [pending, switched] = [newVideoUrl(), newVideoUrl()]
    const [pendingId, switchedId] = [await moved(pending), await moved(switched)]
    const { id: postId } = await createPost(admin.id, [pending], { youtubeUrls: [watchUrl(switchedId)] })
    setRemote({ [pendingId]: { channelId: 'UCother' }, [switchedId]: { channelId: 'UCother' } })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ changed: 0, waiting: 0 })
    expect((await mediaOf(postId)).videoUrls).toEqual([pending])
    await expect(deleteMovedOriginals(admin, [pendingId, switchedId])).rejects.toThrow('消せる元の動画はありません')
  })

  it('止められた動画は元のまま残し、待ち続けない。上げた直後で見つからない間は待つ', async () => {
    const admin = await connect()
    const [blocked, fine, late] = [newVideoUrl(), newVideoUrl(), newVideoUrl()]
    const { id: postId } = await createPost(admin.id, [blocked, fine])
    const { id: latePost } = await createPost(admin.id, [late])
    const [blockedId, fineId, lateId] = [await moved(blocked), await moved(fine), await moved(late)]
    setRemote({ [blockedId]: { uploadStatus: 'rejected', reason: 'claim' }, [lateId]: null })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toMatchObject({ changed: 1, waiting: 1 })
    expect(await mediaOf(postId)).toEqual({ videoUrls: [blocked], youtubeUrls: [watchUrl(fineId)] })
    expect((await mediaOf(latePost)).videoUrls).toEqual([late])

    const { videos } = await listYouTubeVideos(admin, NOW)
    expect(videos.find((video) => video.id === blockedId)).toMatchObject({ post: null, replaces: { id: postId }, move: 'kept', condition: { state: 'blocked' } })
    expect(videos.find((video) => video.id === fineId)).toMatchObject({ post: { id: postId }, replaces: null, move: 'switched' })
    // まだ YouTube の一覧に出ないだけの動画は、待っている扱いにする
    expect(videos.find((video) => video.id === lateId)).toMatchObject({ move: 'waiting', condition: { state: 'missing' } })
    // 止められた動画は、YouTube から消せる。報告で使っている元の動画は消えない
    await deleteUnusedYouTubeVideo(admin, blockedId)
    expect(deleteVideo).toHaveBeenCalledWith('access', blockedId)
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })

  it('読み込んだあとにほかの人が報告を保存していたら、その報告は変えずに次へ回す', async () => {
    const admin = await connect()
    const urls = [newVideoUrl(), newVideoUrl()]
    const posts = [await createPost(admin.id, [urls[0]]), await createPost(admin.id, [urls[1]])]
    for (const url of urls) await moved(url)
    // 1つ目の報告を入れ替えている間に、だれかが両方を保存する
    jest.mocked(updateVideoText).mockImplementationOnce(async () => {
      for (const { id } of posts) await prisma.post.update({ where: { id }, data: { content: '書き足した' } })
    })
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toEqual({ changed: 1, waiting: 1 })
    const media = await Promise.all(posts.map(({ id }) => mediaOf(id)))
    expect(media.filter(({ videoUrls, youtubeUrls }) => videoUrls.length === 1 && youtubeUrls.length === 0)).toHaveLength(1)
    await expect(switchMovedVideosAsAdmin(admin, NOW)).resolves.toEqual({ changed: 1, waiting: 0 })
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
  it('画面に出ていて、入れ替わって、YouTube で再生でき、サムネ用の写真を取ってあるものだけを消す。消せなかった分は、もう一度消せる', async () => {
    const admin = await connect()
    // 本番には、拡張子が大文字の動画もある
    const [fine, stuck, blocked, unswitched, unseen] = [newVideoUrl('MP4'), newVideoUrl(), newVideoUrl(), newVideoUrl(), newVideoUrl()]
    const taken = { photoUrls: [`${videoPublicBase()}/thumbnails/x.jpg`] }
    const [fineId, stuckId, blockedId, unswitchedId, unseenId] = [await moved(fine, taken), await moved(stuck, taken), await moved(blocked, taken), await moved(unswitched, taken), await moved(unseen, taken)]
    // サムネ用の写真を、まだ取っていない動画
    const bare = newVideoUrl()
    const bareId = await moved(bare)
    const shown = [fineId, stuckId, blockedId, unswitchedId, bareId]
    await createPost(admin.id, [unswitched], { youtubeUrls: [fineId, stuckId, blockedId, unseenId, bareId].map(watchUrl) })
    setRemote({ [blockedId]: { blockedIn: ['JP'] } })
    jest.mocked(deleteVideoObject).mockImplementation(async (key) => {
      if (key === keyOf(stuck)) throw new Error('timeout')
    })
    await expect(deleteMovedOriginals(admin, shown)).rejects.toThrow('もう一度押してください')
    expect(deletedKeys()).toContain(keyOf(fine))
    for (const kept of [blocked, unswitched, unseen, bare]) expect(deletedKeys()).not.toContain(keyOf(kept))

    jest.mocked(deleteVideoObject).mockReset()
    await deleteMovedOriginals(admin, shown)
    expect(deletedKeys()).toContain(keyOf(stuck))
    expect(deletedKeys()).not.toContain(keyOf(fine))
    await expect(deleteMovedOriginals(admin, shown)).rejects.toThrow('消せる元の動画はありません')
    await expect(deleteMovedOriginals(admin, 'all')).rejects.toThrow('消せる元の動画はありません')
  })

  it('名前の形が違って消せない動画は、消したことにしない', async () => {
    const admin = await connect()
    const url = `${videoPublicBase()}/videos/${newId()}.mov`
    const id = await moved(url, { photoUrls: [`${videoPublicBase()}/thumbnails/x.jpg`] })
    await createPost(admin.id, [], { youtubeUrls: [watchUrl(id)] })
    await expect(deleteMovedOriginals(admin, [id])).rejects.toThrow('消せなかった動画があります')
    expect((await prisma.youTubeVideo.findUniqueOrThrow({ where: { id } })).sourceUrl).toBe(url)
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

  it('YouTube から消している間に報告が入れ替わっても、元の動画は消さない', async () => {
    const admin = await connect()
    const url = newVideoUrl()
    const id = await moved(url)
    const { id: postId } = await createPost(admin.id, [url])
    jest.mocked(deleteVideo).mockImplementationOnce(async () => {
      await prisma.post.update({ where: { id: postId }, data: { videoUrls: [], youtubeUrls: [watchUrl(id)] } })
    })
    await deleteUnusedYouTubeVideo(admin, id)
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })

  it('YouTube で消された動画を一覧から外しても、最後の1つになった元の動画は消さない', async () => {
    const admin = await connect()
    const id = await moved(newVideoUrl())
    setRemote({ [id]: null })
    await deleteUnusedYouTubeVideo(admin, id, true)
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })

  it('消そうとした瞬間に、ほかの人が一覧から外していたら、元の動画は消さない', async () => {
    const admin = await connect()
    const id = await moved(newVideoUrl())
    const removedFirst = async () => {
      await prisma.youTubeVideo.delete({ where: { id } })
      return []
    }
    jest.mocked(findVideoRecords).mockImplementationOnce(removedFirst as unknown as typeof findVideoRecords)
    await deleteUnusedYouTubeVideo(admin, id)
    expect(deleteVideo).not.toHaveBeenCalled()
    expect(deleteVideoObject).not.toHaveBeenCalled()
  })
})
