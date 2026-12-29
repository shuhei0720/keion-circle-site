// 動画のサムネを、活動報告に合わせて付ける手順を、DB をまたいで確かめる。
import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { deleteVideoObject, putVideoObject, readVideoObject, videoUrlOf } from '@/lib/video-storage'
import { YouTubeApiError, deleteVideo, exchangeCode, getOwnChannel, getStills, refreshAccessToken, setThumbnail } from '@/lib/youtube-api'
import { drawThumbnail } from '@/features/youtube/thumbnail/thumbnail-image'
import { thumbnailMark } from '@/features/youtube/thumbnail/thumbnail.logic'
import type { Actor } from '@/lib/session'
import { finishConnection } from '@/features/youtube/youtube-connection.service'
import { watchUrl } from '@/features/youtube/youtube.logic'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { addVideoPhotos as addPhotos, chooseThumbnailPhoto, getThumbnailChoices, syncPostThumbnails, syncThumbnailsDaily } from '../post-thumbnails.service'
import { cleanUpPostMedia } from '../posts.service'

// YouTube と保存先には出ていかない
jest.mock('@/lib/youtube-api', () => ({
  ...jest.requireActual('@/lib/youtube-api'),
  exchangeCode: jest.fn(),
  refreshAccessToken: jest.fn(),
  getOwnChannel: jest.fn(),
  deleteVideo: jest.fn(),
  setThumbnail: jest.fn(),
  getStills: jest.fn(),
}))
jest.mock('@/lib/video-storage', () => ({ ...jest.requireActual('@/lib/video-storage'), putVideoObject: jest.fn(), readVideoObject: jest.fn(), deleteVideoObject: jest.fn() }))
// 文字を描く部品（next/og）は、Jest の中では動かない。どの写真と文字を渡したかを確かめる。できあがりの画像は E2E で見る
jest.mock('@/features/youtube/thumbnail/thumbnail-image', () => ({ ...jest.requireActual('@/features/youtube/thumbnail/thumbnail-image'), drawThumbnail: jest.fn() }))

const CHANNEL = 'UCtest'
const NOW = new Date('2026-12-26T19:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000
const newId = () => `it-${randomBytes(4).toString('hex')}`
/** YouTube に付けた順の、動画と文字 */
const applied = () => jest.mocked(setThumbnail).mock.calls.map(([, id], index) => [id, jest.mocked(drawThumbnail).mock.calls[index][1].main])
const row = (id: string) => prisma.youTubeVideo.findUniqueOrThrow({ where: { id } })

/** 保存先の中身 */
const stored = new Map<string, Uint8Array>()
let jpeg: string

beforeAll(async () => {
  const noise = { type: 'gaussian', mean: 128, sigma: 60 } as const
  jpeg = (await sharp({ create: { width: 640, height: 360, channels: 3, background: '#888', noise } }).jpeg().toBuffer()).toString('base64')
})
beforeEach(async () => {
  jest.resetAllMocks()
  stored.clear()
  jest.mocked(exchangeCode).mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh-value', scopes: ['https://www.googleapis.com/auth/youtube.force-ssl'] })
  jest.mocked(refreshAccessToken).mockResolvedValue('access')
  jest.mocked(getOwnChannel).mockResolvedValue({ id: CHANNEL, title: '結合テストのチャンネル', uploadsPlaylistId: 'UU', longUploads: 'allowed' })
  jest.mocked(getStills).mockResolvedValue([])
  jest.mocked(putVideoObject).mockImplementation(async (key, body) => void stored.set(key, body as Uint8Array))
  jest.mocked(readVideoObject).mockImplementation(async (key) => {
    const body = stored.get(key)
    if (!body) throw new Error('保存先に無い')
    return body
  })
  jest.mocked(deleteVideoObject).mockImplementation(async (key) => void stored.delete(key))
  jest.mocked(drawThumbnail).mockResolvedValue(new Uint8Array([1]))
  await prisma.youTubeConnection.deleteMany()
})
afterAll(async () => {
  await prisma.youTubeConnection.deleteMany()
  await prisma.youTubeVideo.deleteMany({ where: { id: { startsWith: 'it-' } } })
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'youtube-thumbnails:' } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

async function connect() {
  const siteAdmin = await createTestUser('site_admin')
  await expect(finishConnection(siteAdmin, 'code', NOW)).resolves.toBe('connected')
  return siteAdmin
}
/** サイトから上げた動画。何も書かなければ、前の日に上げたもの */
async function recorded(over: { channelId?: string; createdAt?: Date; sourceUrl?: string } = {}): Promise<string> {
  const id = newId()
  await prisma.youTubeVideo.create({ data: { id, channelId: CHANNEL, title: 'IMG_0001', createdAt: new Date(NOW.getTime() - DAY_MS), ...over } })
  return id
}
const createPost = (userId: string, ids: string[], title = '9月練習 - 活動報告', status = 'published') => prisma.post.create({ data: { title, content: '', status, userId, youtubeUrls: ids.map(watchUrl) }, select: { id: true } })
/** 動画から取った写真を渡す。何も書かなければ、動画の終わりまで見て選んだもの */
const addVideoPhotos = (actor: Actor, videoId: string, photos: unknown, blurred: boolean, now: Date, complete = true) => addPhotos(actor, { videoId, photos, blurred, complete }, now)
const addSong = (postId: string, videoId: string, title: string) => prisma.postSong.create({ data: { postId, videoUrl: watchUrl(videoId), title, startSeconds: 0 } })

/** 確認用のサイト（Vercel のプレビュー）として動かす */
async function onPreview(run: () => Promise<void>): Promise<void> {
  const before = process.env.VERCEL_ENV
  try {
    process.env.VERCEL_ENV = 'preview'
    await run()
  } finally {
    if (before === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = before
  }
}

describe('写真を受け取る', () => {
  it('管理者だけが渡せる。このサイトから上げていない動画・JPEG でないもの・7枚以上は断り、何も保存しない', async () => {
    const [admin, member] = [await createTestUser('admin'), await createTestUser('member')]
    const id = await recorded()
    await expect(addVideoPhotos(member, id, [jpeg], false, NOW)).rejects.toThrow(ForbiddenError)
    await expect(addVideoPhotos(admin, newId(), [jpeg], false, NOW)).rejects.toThrow('このサイトから上げた動画ではありません')
    await expect(addVideoPhotos(admin, '../x', [jpeg], false, NOW)).rejects.toThrow(ValidationError)
    // 頭だけ JPEG で、途中で切れたものも断る
    const cut = jpeg.slice(0, 400)
    for (const photos of [[], 'x', [1], [Buffer.from('<svg/>').toString('base64')], [jpeg, cut], Array(7).fill(jpeg)]) await expect(addVideoPhotos(admin, id, photos, false, NOW)).rejects.toThrow('写真の指定が正しくありません')
    expect(putVideoObject).not.toHaveBeenCalled()
    await addVideoPhotos(admin, id, Array(6).fill(jpeg), true, NOW)
    expect(await row(id)).toMatchObject({ photoBlurred: true, photoUrl: null, thumbnail: null })
    expect((await row(id)).photoUrls).toHaveLength(6)
  })

  it('途中までしか読めなかった写真は、まだ1枚も無いときだけ使う。取ってある写真と、選び直した写真は残す', async () => {
    const admin = await connect()
    const id = await recorded()
    await createPost(admin.id, [id])
    await addVideoPhotos(admin, id, [jpeg], false, NOW, false)
    expect((await row(id)).photoUrls).toHaveLength(1)
    await addVideoPhotos(admin, id, [jpeg, jpeg], false, NOW)
    await chooseThumbnailPhoto(admin, id, (await row(id)).photoUrls[1])
    const before = await row(id)
    expect(before.photoUrls).toHaveLength(2)
    await addVideoPhotos(admin, id, [jpeg], true, NOW, false)
    expect(await row(id)).toEqual(before)
    expect([...stored.keys()].map(videoUrlOf).sort()).toEqual([...before.photoUrls].sort())
  })

  it('取り直したら、前の写真は保存先から消す', async () => {
    const admin = await createTestUser('admin')
    const id = await recorded()
    await addVideoPhotos(admin, id, [jpeg, jpeg], false, NOW)
    const before = [...stored.keys()]
    await addVideoPhotos(admin, id, [jpeg], false, NOW)
    expect(stored.size).toBe(1)
    expect(before).not.toContain([...stored.keys()][0])

    // 前の写真を消せなくても、新しい写真に替わる
    jest.mocked(deleteVideoObject).mockRejectedValue(new Error('timeout'))
    const { photoUrls } = await row(id)
    await addVideoPhotos(admin, id, [jpeg], false, NOW)
    expect((await row(id)).photoUrls).not.toEqual(photoUrls)
  })

  it('1枚でも置けなければ、置けた分も残さない。前の写真はそのまま', async () => {
    const admin = await createTestUser('admin')
    const id = await recorded()
    await addVideoPhotos(admin, id, [jpeg], false, NOW)
    const before = await row(id)
    jest.mocked(putVideoObject).mockRejectedValueOnce(new Error('timeout'))
    await expect(addVideoPhotos(admin, id, [jpeg, jpeg, jpeg], false, NOW)).rejects.toThrow('timeout')
    expect(await row(id)).toEqual(before)
    expect([...stored.keys()].map(videoUrlOf)).toEqual(before.photoUrls)
  })

  it('置いている間に、動画が消えた・ほかの人の写真に入れ替わったら、置いた写真を残さない', async () => {
    const admin = await createTestUser('admin')
    const [removed, shared] = [await recorded(), await recorded()]
    const whilePutting = (change: () => Promise<unknown>) =>
      jest.mocked(putVideoObject).mockImplementationOnce(async (key, body) => {
        stored.set(key, body as Uint8Array)
        await change()
      })
    whilePutting(() => prisma.youTubeVideo.delete({ where: { id: removed } }))
    await addVideoPhotos(admin, removed, [jpeg, jpeg], false, NOW)
    expect(stored.size).toBe(0)

    whilePutting(() => addVideoPhotos(admin, shared, [jpeg], false, NOW))
    await addVideoPhotos(admin, shared, [jpeg, jpeg], true, NOW)
    const { photoUrls, photoBlurred } = await row(shared)
    expect(photoUrls).toHaveLength(1)
    expect(photoBlurred).toBe(false)
    expect([...stored.keys()].map(videoUrlOf)).toEqual(photoUrls)
  })

  it('ブラウザで取れなければ、YouTube のコマから取る。上げてから6時間までは小さいコマしか無いので、取らずに理由を返す', async () => {
    const admin = await connect()
    const SIX_HOURS = 6 * 60 * 60 * 1000
    const [id, fresh] = [await recorded({ createdAt: new Date(NOW.getTime() - SIX_HOURS) }), await recorded({ createdAt: new Date(NOW.getTime() - SIX_HOURS + 1) })]
    await createPost(admin.id, [id])
    await expect(addVideoPhotos(admin, id, null, false, NOW)).rejects.toThrow('写真を取れませんでした')
    jest.mocked(getStills).mockResolvedValue(Array(3).fill(new Uint8Array(Buffer.from(jpeg, 'base64'))))
    await expect(addVideoPhotos(admin, fresh, null, false, NOW)).rejects.toThrow('写真を取れませんでした')
    await addVideoPhotos(admin, id, null, false, NOW)
    const { photoUrls, photoBlurred } = await row(id)
    expect(photoUrls).toHaveLength(3)
    expect(photoBlurred).toBe(false)
    const { width, height } = await sharp(stored.values().next().value).metadata()
    expect(width / height).toBeCloseTo(64 / 27, 1)
    expect(applied()).toEqual([[id, '9月練習']])
  })
})

describe('サムネを付ける', () => {
  it('公開した報告の動画に付ける。同じ中身なら付け直さず、曲や題名が変わったら付け直す', async () => {
    const admin = await connect()
    const [first, second, bare] = [await recorded(), await recorded(), await recorded()]
    for (const id of [first, second]) await addVideoPhotos(admin, id, [jpeg], false, NOW)
    const post = await createPost(admin.id, [first, second, bare, newId()], '9月練習 - 活動報告', 'draft')
    await syncPostThumbnails(post.id)
    expect(setThumbnail).not.toHaveBeenCalled()

    await prisma.post.update({ where: { id: post.id }, data: { status: 'published' } })
    // 写真の無い動画（bare）と、手で貼った動画には付けない
    await syncPostThumbnails(post.id)
    expect(applied()).toEqual([[first, '9月練習'], [second, '9月練習']])
    expect(jest.mocked(drawThumbnail).mock.calls[1][1].sub).toBe('BOLD 軽音 2本目')

    await addSong(post.id, second, '宿命')
    await syncPostThumbnails(post.id)
    expect(applied().slice(2)).toEqual([[second, '宿命']])

    await prisma.post.update({ where: { id: post.id }, data: { title: '10月練習' } })
    await syncPostThumbnails(post.id)
    await syncPostThumbnails(post.id)
    expect(applied().slice(3)).toEqual([[first, '10月練習'], [second, '宿命']])
  })

  it('予定の日付を入れる。練習とライブを書き分ける。メンバーにしか見せない予定の題名は、入れない', async () => {
    const admin = await connect()
    const id = await recorded()
    await addVideoPhotos(admin, id, [jpeg], false, NOW)
    const date = new Date('2026-09-19T18:30:00Z')
    const event = await prisma.event.create({ data: { title: 'ひみつの送別会', date, userId: admin.id } })
    const post = await createPost(admin.id, [id], '9月19日 企画ライブ 活動報告')
    await prisma.post.update({ where: { id: post.id }, data: { eventId: event.id } })
    await syncPostThumbnails(post.id)
    expect(jest.mocked(drawThumbnail).mock.calls[0][1]).toEqual({ main: '企画ライブ', sub: 'ライブ 2026.9.19' })
  })

  it('1本に付けられなくても、残りには付ける。1日の上限なら、残りを試さずに止める', async () => {
    const admin = await connect()
    const [first, second] = [await recorded(), await recorded()]
    for (const id of [first, second]) await addVideoPhotos(admin, id, [jpeg], false, NOW)
    const post = await createPost(admin.id, [first, second])
    jest.mocked(setThumbnail).mockRejectedValueOnce(new YouTubeApiError(404, 'videoNotFound'))
    await syncPostThumbnails(post.id)
    expect(await row(first)).toMatchObject({ thumbnail: null })
    expect((await row(second)).thumbnail).not.toBeNull()

    jest.mocked(setThumbnail).mockClear()
    await prisma.post.update({ where: { id: post.id }, data: { title: '別の題名' } })
    jest.mocked(setThumbnail).mockRejectedValueOnce(new YouTubeApiError(403, 'quotaExceeded'))
    await expect(syncPostThumbnails(post.id)).rejects.toThrow('1日の上限')
    expect(setThumbnail).toHaveBeenCalledTimes(1)
  })

  it('選び直した写真を YouTube に付けられなければ、理由を返す。前につないでいたチャンネルの動画は、頼まずに断る', async () => {
    const admin = await connect()
    const [mine, old] = [await recorded(), await recorded({ channelId: 'UCold' })]
    for (const id of [mine, old]) await addVideoPhotos(admin, id, [jpeg, jpeg], false, NOW)
    await createPost(admin.id, [mine])
    await createPost(admin.id, [old])
    const choose = async (id: string) => chooseThumbnailPhoto(admin, id, (await row(id)).photoUrls[1])
    jest.mocked(setThumbnail).mockRejectedValueOnce(new YouTubeApiError(403, 'forbidden'))
    await expect(choose(mine)).rejects.toThrow('電話番号の確認')
    jest.mocked(setThumbnail).mockRejectedValueOnce(new YouTubeApiError(500, 'backendError'))
    await expect(choose(mine)).rejects.toThrow('翌朝までに自動で')
    jest.mocked(setThumbnail).mockClear()
    await expect(choose(old)).rejects.toThrow('前につないでいたチャンネル')
    expect(setThumbnail).not.toHaveBeenCalled()
  })

  it('2つの報告に付いた動画は、公開中の新しいほうに合わせる。新しい下書きには合わせない', async () => {
    const admin = await connect()
    const [shared, other] = [await recorded(), await recorded()]
    for (const id of [shared, other]) await addVideoPhotos(admin, id, [jpeg, jpeg], false, NOW)
    const older = await createPost(admin.id, [shared, other], '前の報告')
    const newer = await createPost(admin.id, [shared], '新しい報告')
    await createPost(admin.id, [shared], '書きかけの報告', 'draft')
    await syncPostThumbnails(older.id)
    expect(applied()).toEqual([[other, '前の報告']])
    expect((await getThumbnailChoices(admin, shared)).post).toEqual({ id: newer.id, title: '新しい報告', published: true })
    await chooseThumbnailPhoto(admin, shared, (await row(shared)).photoUrls[1])
    expect(applied().slice(1)).toEqual([[shared, '新しい報告']])
  })

  it('2つの報告に付いた動画があっても、ピンぼけの動画が借りる写真は、選び直す画面に出すものと同じ', async () => {
    const admin = await connect()
    const [blurred, shared] = [await recorded(), await recorded()]
    await addVideoPhotos(admin, blurred, [jpeg], true, NOW)
    await addVideoPhotos(admin, shared, [jpeg], false, NOW)
    const older = await createPost(admin.id, [blurred, shared], '前の報告')
    await createPost(admin.id, [shared], '新しい報告')
    await syncPostThumbnails(older.id)
    const [borrowed] = (await row(shared)).photoUrls
    expect((await getThumbnailChoices(admin, blurred)).current).toBe(borrowed)
    expect((await row(blurred)).thumbnail).toBe(thumbnailMark(borrowed, { main: '前の報告', sub: 'BOLD 軽音 1本目' }))
  })

  it('YouTube の上限で付けられなければ、あとで付くと返す。写真を渡さなくても、取ってある写真で付け直せる', async () => {
    const admin = await connect()
    const id = await recorded({ createdAt: NOW, sourceUrl: videoUrlOf('videos/kept.mp4') })
    await createPost(admin.id, [id])
    jest.mocked(setThumbnail).mockRejectedValueOnce(new YouTubeApiError(429, 'uploadRateLimitExceeded'))
    expect(await addVideoPhotos(admin, id, [jpeg], false, NOW)).toEqual({ later: true })
    const { photoUrls, thumbnail } = await row(id)
    expect([photoUrls.length, thumbnail]).toEqual([1, null])
    expect(await addVideoPhotos(admin, id, null, false, NOW)).toEqual({ later: false })
    expect(getStills).not.toHaveBeenCalled()
    expect(await row(id)).toMatchObject({ photoUrls, thumbnail: expect.any(String) })
  })

  it('1本に付けるとき、まだ付いていないほかの動画までは試さない。付いているものは、借りる写真が変わればそろえる', async () => {
    const admin = await connect()
    const [refused, blurred, clear] = [await recorded(), await recorded(), await recorded()]
    await createPost(admin.id, [refused, blurred, clear])
    jest.mocked(setThumbnail).mockRejectedValueOnce(new YouTubeApiError(403, 'forbidden'))
    await expect(addVideoPhotos(admin, refused, [jpeg], true, NOW)).rejects.toThrow('電話番号の確認')
    await addVideoPhotos(admin, blurred, [jpeg], true, NOW)
    jest.mocked(setThumbnail).mockClear()
    await addVideoPhotos(admin, clear, [jpeg], false, NOW)
    expect(jest.mocked(setThumbnail).mock.calls.map(([, id]) => id).sort()).toEqual([blurred, clear].sort())
    expect((await row(refused)).thumbnail).toBeNull()
  })

  it('この動画に付いていれば、写真を借りているほかの動画で上限に当たっても、付いたと返す。この動画の断られた理由も、隠れない', async () => {
    const admin = await connect()
    const [blurred, clear, old] = [await recorded(), await recorded(), await recorded({ channelId: 'UCold' })]
    await createPost(admin.id, [blurred, clear, old])
    await addVideoPhotos(admin, blurred, [jpeg], true, NOW)
    const limited = new YouTubeApiError(403, 'quotaExceeded')
    jest.mocked(setThumbnail).mockResolvedValueOnce(undefined).mockRejectedValueOnce(limited)
    expect(await addVideoPhotos(admin, clear, [jpeg, jpeg], false, NOW)).toEqual({ later: false })
    expect((await row(clear)).thumbnail).not.toBeNull()

    jest.mocked(setThumbnail).mockRejectedValueOnce(limited)
    await expect(addVideoPhotos(admin, old, [jpeg], false, NOW)).rejects.toThrow('前につないでいたチャンネル')
  })

  it('確認用のサイトでは、本番の動画を変えない', async () => {
    const admin = await connect()
    const id = await recorded()
    await addVideoPhotos(admin, id, [jpeg, jpeg], false, NOW)
    const post = await createPost(admin.id, [id])
    const before = await row(id)
    await onPreview(async () => {
      await expect(addVideoPhotos(admin, id, [jpeg], false, NOW)).rejects.toThrow('確認用のサイト')
      await expect(chooseThumbnailPhoto(admin, id, before.photoUrls[1])).rejects.toThrow('確認用のサイト')
      await syncPostThumbnails(post.id)
      await syncThumbnailsDaily(NOW)
    })
    expect(setThumbnail).not.toHaveBeenCalled()
    expect(await row(id)).toEqual(before)
  })
})

describe('写真を選び直す', () => {
  it('同じ報告の動画から取った写真だけを選べる。選ぶと付け直す', async () => {
    const admin = await connect()
    const [mine, sibling, stranger] = [await recorded(), await recorded(), await recorded()]
    for (const id of [mine, sibling, stranger]) await addVideoPhotos(admin, id, [jpeg, jpeg], false, NOW)
    const post = await createPost(admin.id, [mine, sibling])
    await createPost(admin.id, [stranger])
    await syncPostThumbnails(post.id)
    jest.mocked(setThumbnail).mockClear()

    const choices = await getThumbnailChoices(admin, mine)
    expect(choices).toMatchObject({ current: (await row(mine)).photoUrls[0], own: (await row(mine)).photoUrls, others: (await row(sibling)).photoUrls, post: { published: true } })
    await expect(chooseThumbnailPhoto(admin, mine, (await row(stranger)).photoUrls[0])).rejects.toThrow(ValidationError)
    await expect(chooseThumbnailPhoto(admin, mine, 'https://example.com/x.jpg')).rejects.toThrow(ValidationError)
    expect(setThumbnail).not.toHaveBeenCalled()

    await chooseThumbnailPhoto(admin, mine, choices.others[1])
    expect(jest.mocked(setThumbnail).mock.calls.map(([, id]) => id)).toEqual([mine])
    expect((await getThumbnailChoices(admin, mine)).current).toBe(choices.others[1])
  })

  it('ほかの動画がずっとピンぼけなら、その写真は候補に出さない。自分の写真は、ピンぼけでも出す', async () => {
    const admin = await connect()
    const [mine, blurred] = [await recorded(), await recorded()]
    await addVideoPhotos(admin, mine, [jpeg], false, NOW)
    await addVideoPhotos(admin, blurred, [jpeg], true, NOW)
    await createPost(admin.id, [mine, blurred])
    expect((await getThumbnailChoices(admin, mine)).others).toEqual([])
    const choices = await getThumbnailChoices(admin, blurred)
    expect(choices.own).toHaveLength(1)
    const [borrowed] = (await row(mine)).photoUrls
    expect(choices).toMatchObject({ others: [borrowed], current: borrowed })
  })

  it('メンバーは開けない・選べない。報告に付いていない動画は「見つからない」', async () => {
    const [admin, member] = [await createTestUser('admin'), await createTestUser('member')]
    const id = await recorded()
    await expect(getThumbnailChoices(member, id)).rejects.toThrow(ForbiddenError)
    await expect(chooseThumbnailPhoto(member, id, 'x')).rejects.toThrow(ForbiddenError)
    await expect(getThumbnailChoices(admin, id)).rejects.toThrow(NotFoundError)
  })

  it('動画を消すと、写真も保存先から消える。その写真を借りていた動画は、自分の写真に戻る', async () => {
    const admin = await connect()
    const [mine, sibling] = [await recorded(), await recorded()]
    for (const id of [mine, sibling]) await addVideoPhotos(admin, id, [jpeg], false, NOW)
    const post = await createPost(admin.id, [mine, sibling])
    await chooseThumbnailPhoto(admin, mine, (await row(sibling)).photoUrls[0])
    await prisma.post.update({ where: { id: post.id }, data: { youtubeUrls: [watchUrl(mine)] } })
    await cleanUpPostMedia([watchUrl(sibling)])
    expect(deleteVideo).toHaveBeenCalledTimes(1)
    expect((await getThumbnailChoices(admin, mine)).current).toBe((await row(mine)).photoUrls[0])
    expect([...stored.keys()].map(videoUrlOf)).toEqual((await row(mine)).photoUrls)
  })
})

describe('毎日の処理', () => {
  // ほかの試しやほかの報告の分は数えず、自分の動画だけを見る
  const mineOnly = (ids: string[]) => applied().filter(([id]) => ids.includes(id))
  const clearClaims = () => prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'youtube-thumbnails:' } } })
  beforeEach(clearClaims)

  it('付いていない動画に、1日1回だけ付ける。上げたばかりの動画は、次の日に回す', async () => {
    const admin = await connect()
    const [old, fresh] = [await recorded(), await recorded({ createdAt: NOW })]
    await createPost(admin.id, [old, fresh])
    jest.mocked(getStills).mockResolvedValue([new Uint8Array(Buffer.from(jpeg, 'base64'))])
    await syncThumbnailsDaily(NOW)
    expect(mineOnly([old, fresh])).toEqual([[old, '9月練習']])
    await syncThumbnailsDaily(NOW)
    expect(mineOnly([old, fresh])).toHaveLength(1)
    await syncThumbnailsDaily(new Date(NOW.getTime() + DAY_MS))
    expect(mineOnly([old, fresh])).toEqual([[old, '9月練習'], [fresh, '9月練習']])
  })

  it('YouTube の小さいコマは、上と下の黒い帯を切ってから使う', async () => {
    const admin = await connect()
    const id = await recorded()
    await createPost(admin.id, [id])
    const picture = await sharp(Buffer.from(jpeg, 'base64')).resize(480, 270).toBuffer()
    const still = await sharp({ create: { width: 480, height: 360, channels: 3, background: '#000' } }).composite([{ input: picture, left: 0, top: 45 }]).jpeg().toBuffer()
    jest.mocked(getStills).mockResolvedValue([new Uint8Array(still)])
    await syncThumbnailsDaily(NOW)
    const [photo] = [...stored.values()]
    const { width = 0, height = 0 } = await sharp(photo).metadata()
    for (const top of [0, height - 4]) {
      const { channels } = await sharp(await sharp(photo).extract({ left: 0, top, width, height: 4 }).toBuffer()).stats()
      expect(channels[0].mean).toBeGreaterThan(80)
    }
  })

  it('YouTube の上限で付けられなかった動画と、選び直した写真は、上限が戻ったあとの回に付く', async () => {
    const admin = await connect()
    const [fresh, chosen] = [await recorded(), await recorded()]
    await createPost(admin.id, [fresh])
    await createPost(admin.id, [chosen])
    await addVideoPhotos(admin, chosen, [jpeg, jpeg], false, NOW)
    const [, second] = (await row(chosen)).photoUrls
    jest.mocked(setThumbnail).mockRejectedValue(new YouTubeApiError(403, 'quotaExceeded'))
    expect(await addVideoPhotos(admin, fresh, [jpeg], false, NOW)).toEqual({ later: true })
    expect(await chooseThumbnailPhoto(admin, chosen, second)).toEqual({ later: true })
    expect((await getThumbnailChoices(admin, chosen)).current).toBe(second)
    // 次の回までに上限が戻っていないことがある（1日の上限が戻るのは夕方）
    await syncThumbnailsDaily(NOW)

    jest.mocked(setThumbnail).mockReset()
    jest.mocked(drawThumbnail).mockClear()
    await syncThumbnailsDaily(new Date(NOW.getTime() + DAY_MS))
    expect(mineOnly([fresh, chosen])).toHaveLength(2)
    expect((await row(chosen)).thumbnail).toBe(thumbnailMark(second, { main: '9月練習', sub: 'BOLD 軽音' }))
  })

  it('1日の上限に達したら、残りは次の日に回す。2つの報告に付いた動画は、新しいほうに合わせる', async () => {
    const admin = await connect()
    const [shared, other] = [await recorded(), await recorded()]
    for (const id of [shared, other]) await addVideoPhotos(admin, id, [jpeg], false, NOW)
    await createPost(admin.id, [shared, other], '前の報告')
    await createPost(admin.id, [shared], '新しい報告')
    jest.mocked(setThumbnail).mockRejectedValue(new YouTubeApiError(403, 'quotaExceeded'))
    await syncThumbnailsDaily(NOW)
    expect(setThumbnail).toHaveBeenCalledTimes(1)

    jest.mocked(setThumbnail).mockReset()
    jest.mocked(drawThumbnail).mockClear()
    await syncThumbnailsDaily(new Date(NOW.getTime() + DAY_MS))
    expect(mineOnly([shared, other])).toEqual([[shared, '新しい報告'], [other, '前の報告']])
  })

  it('元の動画がサイトに残っている動画は、YouTube のコマで済ませない。写真を取ってあれば付ける', async () => {
    const admin = await connect()
    const source = (name: string) => videoUrlOf(`videos/${name}.mp4`)
    const [bare, taken] = [await recorded({ sourceUrl: source('bare') }), await recorded({ sourceUrl: source('taken') })]
    await addVideoPhotos(admin, taken, [jpeg], false, NOW)
    await createPost(admin.id, [bare, taken])
    jest.mocked(getStills).mockResolvedValue([new Uint8Array(Buffer.from(jpeg, 'base64'))])
    await syncThumbnailsDaily(NOW)
    expect(mineOnly([bare, taken])).toEqual([[taken, '9月練習']])
    expect((await row(bare)).photoUrls).toEqual([])
  })

  it('1本だけが断られ続けても、それより古い報告には付ける', async () => {
    const admin = await connect()
    const [older, refused] = [await recorded(), await recorded()]
    for (const id of [older, refused]) await addVideoPhotos(admin, id, [jpeg], false, NOW)
    await createPost(admin.id, [older], '前の報告')
    await createPost(admin.id, [refused], '断られる報告')
    jest.mocked(setThumbnail).mockImplementation(async (_token, id) => {
      if (id === refused) throw new YouTubeApiError(403, 'forbidden')
    })
    await syncThumbnailsDaily(NOW)
    expect((await row(older)).thumbnail).not.toBeNull()
    expect((await row(refused)).thumbnail).toBeNull()
  })

  it('時間が来たら、報告の途中でも止める。残りは次の日に付ける', async () => {
    const admin = await connect()
    const ids = [await recorded(), await recorded()]
    for (const id of ids) await addVideoPhotos(admin, id, [jpeg], false, NOW)
    await createPost(admin.id, ids)
    const now = Date.now
    let waited = 0
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now() + waited)
    try {
      // 1本に1分かかった
      jest.mocked(setThumbnail).mockImplementation(async () => void (waited += 60_000))
      await syncThumbnailsDaily(NOW)
      expect(mineOnly(ids)).toEqual([[ids[0], '9月練習']])
      await syncThumbnailsDaily(new Date(NOW.getTime() + DAY_MS))
      expect(mineOnly(ids).map(([id]) => id)).toEqual(ids)
    } finally {
      clock.mockRestore()
    }
  })
})
