// 保存済みの動画を軽くする機能を、DB をまたいで確かめる（動画の中身の変換は E2E で確かめる）。
import { randomBytes } from 'node:crypto'
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { videoPublicBase } from '@/lib/storage-urls'
import { deleteVideoObject } from '@/lib/video-storage'
import { listVideoInfos, removeVideos } from '@/features/media/media.service'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { listPostVideosToLighten, registerLightVideo } from '../post-videos.service'
import { discardUnsavedMedia, listPostEntries } from '../posts.service'

// 保存先へは実際に出ていかない（消す依頼が出たかだけを確かめる）
jest.mock('@/lib/video-storage', () => ({
  ...jest.requireActual('@/lib/video-storage'),
  deleteVideoObject: jest.fn(async () => undefined),
  findVideoObjectSize: jest.fn(async () => 500_000_000),
}))
const deletedKeys = () => jest.mocked(deleteVideoObject).mock.calls.map(([key]) => key)
const keyOf = (url: string) => url.slice(videoPublicBase()!.length + 1)

const createdUrls: string[] = []

/** このサイトが付ける形の、新しい動画の URL を作る */
function newVideoUrl(ext = 'mp4'): string {
  const url = `${videoPublicBase()}/videos/1766620800000-${randomBytes(6).toString('hex')}.${ext}`
  createdUrls.push(url)
  return url
}

const createPost = (userId: string, videoUrls: string[], over: { status?: string; images?: string[]; createdAt?: Date } = {}) =>
  prisma.post.create({ data: { title: '結合テストの動画', content: '', status: 'published', userId, videoUrls, ...over }, select: { id: true } })

/** 送り終えた軽い動画（送信の仕組みが登録した状態） */
async function sentLightVideo(): Promise<string> {
  const url = newVideoUrl()
  await prisma.videoAsset.create({ data: { url, posterUrl: `${url}-poster`, width: 1280, height: 720, duration: 60, bytes: BigInt(20_000_000) } })
  return url
}

beforeEach(() => jest.mocked(deleteVideoObject).mockClear())

afterAll(async () => {
  await prisma.videoAsset.deleteMany({ where: { url: { in: createdUrls } } })
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('保存済みの動画を軽くする', () => {
  it('一覧には、軽くしたほうがよい動画だけが出る。下書きの動画も出し、同じ動画は1回だけ出す', async () => {
    const admin = await createTestUser('admin')
    const old = newVideoUrl('mov')
    const light = await sentLightVideo()
    const inDraft = newVideoUrl('mov')
    const { id } = await createPost(admin.id, [light, old])
    await createPost(admin.id, [old], { createdAt: new Date('2001-01-01T00:00:00Z') })
    await createPost(admin.id, [inDraft], { status: 'draft' })

    const { videos } = await listPostVideosToLighten(admin)
    const urls = videos.map((video) => video.url)
    expect(urls.filter((url) => url === old)).toHaveLength(1)
    expect(urls).toContain(inDraft)
    expect(urls).not.toContain(light)
    expect(videos.find((video) => video.url === old)).toMatchObject({ postId: id, postTitle: '結合テストの動画', number: 2, bytes: 500_000_000 })
  })

  it('登録すると、報告の URL はそのままで、再生する動画と静止画だけが変わる。一覧からは消える', async () => {
    const admin = await createTestUser('admin')
    const old = newVideoUrl('mov')
    const light = await sentLightVideo()
    const { id } = await createPost(admin.id, [old])

    await registerLightVideo(admin, old, light)
    // 応答が届かずに、同じ依頼がもう一度来ても、結果は変わらない
    await registerLightVideo(admin, old, light)

    expect((await prisma.post.findUniqueOrThrow({ where: { id } })).videoUrls).toEqual([old])
    expect((await listVideoInfos([old]))[0]).toEqual({ url: old, playUrl: light, posterUrl: `${light}-poster`, width: 1280, height: 720, duration: 60 })
    expect((await listPostVideosToLighten(admin)).videos.map((video) => video.url)).not.toContain(old)
    // 軽い動画の単独の登録は残らない
    expect(await prisma.videoAsset.count({ where: { url: light } })).toBe(0)
  })

  it('2人が同時に軽くしても、残るのは1つだけ。もう片方の登録は残らない', async () => {
    const [admin, other] = [await createTestUser('admin'), await createTestUser('admin')]
    const old = newVideoUrl('mov')
    const [lightA, lightB] = [await sentLightVideo(), await sentLightVideo()]
    await createPost(admin.id, [old])

    await Promise.all([registerLightVideo(admin, old, lightA), registerLightVideo(other, old, lightB)])

    const { playUrl } = (await listVideoInfos([old]))[0]
    expect([lightA, lightB]).toContain(playUrl)
    // 使わなかったほうだけを、保存先から消す
    expect(deletedKeys()).toContain(keyOf(playUrl === lightA ? lightB : lightA))
    expect(deletedKeys()).not.toContain(keyOf(playUrl))
    expect(await prisma.videoAsset.count({ where: { url: { in: [lightA, lightB] } } })).toBe(0)
  })

  it('再生に使っている軽い動画は、あとから「外した動画の片付け」を頼まれても消えない', async () => {
    const admin = await createTestUser('admin')
    const old = newVideoUrl('mov')
    const light = await sentLightVideo()
    await createPost(admin.id, [old])
    await registerLightVideo(admin, old, light)

    await discardUnsavedMedia(admin, [light])
    expect(deletedKeys()).toEqual([])
    expect((await listVideoInfos([old]))[0].playUrl).toBe(light)

    // 元の動画を消すときは、軽い動画も、登録も消える
    await removeVideos([old])
    expect(deletedKeys()).toEqual(expect.arrayContaining([keyOf(old), keyOf(light)]))
    expect(await prisma.videoAsset.count({ where: { url: old } })).toBe(0)
  })

  it('ほかの人が先に軽くしていて、自分の動画が片付けられたあとのやり直しは、失敗にしない', async () => {
    const admin = await createTestUser('admin')
    const old = newVideoUrl('mov')
    const [first, second] = [await sentLightVideo(), await sentLightVideo()]
    await createPost(admin.id, [old])
    await registerLightVideo(admin, old, first)
    await registerLightVideo(admin, old, second)
    // 応答が届かなかったので、もう一度
    await registerLightVideo(admin, old, second)
    expect((await listVideoInfos([old]))[0].playUrl).toBe(first)
  })

  it('軽い動画の静止画が無ければ、元の動画の静止画を使い続ける', async () => {
    const admin = await createTestUser('admin')
    const old = newVideoUrl('mov')
    await prisma.videoAsset.create({ data: { url: old, posterUrl: 'https://example.com/old-poster.jpg' } })
    const light = newVideoUrl()
    await prisma.videoAsset.create({ data: { url: light, duration: 60, bytes: BigInt(20_000_000) } })
    await createPost(admin.id, [old])
    await registerLightVideo(admin, old, light)
    expect((await listVideoInfos([old]))[0]).toMatchObject({ playUrl: light, posterUrl: 'https://example.com/old-poster.jpg' })
  })

  it('メンバーは、一覧も登録もできない', async () => {
    const [admin, member] = [await createTestUser('admin'), await createTestUser('member')]
    const old = newVideoUrl('mov')
    const light = await sentLightVideo()
    await createPost(admin.id, [old])
    await expect(listPostVideosToLighten(member)).rejects.toThrow(ForbiddenError)
    await expect(registerLightVideo(member, old, light)).rejects.toThrow(ForbiddenError)
    expect((await listVideoInfos([old]))[0].playUrl).toBe(old)
  })

  it('報告に付いていない動画・ほかの報告の動画・送っていない動画・外部の URL は登録できない', async () => {
    const admin = await createTestUser('admin')
    const old = newVideoUrl('mov')
    const used = await sentLightVideo()
    await createPost(admin.id, [old])
    await createPost(admin.id, [used])
    const light = await sentLightVideo()

    await expect(registerLightVideo(admin, newVideoUrl('mov'), light)).rejects.toThrow(ValidationError)
    await expect(registerLightVideo(admin, old, used)).rejects.toThrow(ValidationError)
    await expect(registerLightVideo(admin, old, newVideoUrl())).rejects.toThrow(ValidationError)
    await expect(registerLightVideo(admin, old, 'https://example.com/videos/1766620800000-0123456789ab.mp4')).rejects.toThrow(ValidationError)
    await expect(registerLightVideo(admin, old, old)).rejects.toThrow(ValidationError)
    await expect(registerLightVideo(admin, old, undefined)).rejects.toThrow(ValidationError)
    expect((await listVideoInfos([old]))[0].playUrl).toBe(old)
  })
})

describe('一覧に出す動画の静止画', () => {
  it('写真の無い報告にだけ付ける。静止画の無い動画は飛ばす', async () => {
    const admin = await createTestUser('admin')
    const withPoster = await sentLightVideo()
    const createdAt = new Date('1991-05-10T00:00:00Z')
    const plain = await createPost(admin.id, [newVideoUrl('mov'), withPoster], { createdAt })
    const withPhoto = await createPost(admin.id, [withPoster], { createdAt, images: ['https://example.com/a.jpg'] })
    const { items } = await listPostEntries(null, { month: '1991-05', perPage: 50 })
    expect(items.find((post) => post.id === plain.id)?.posterUrls).toEqual([`${withPoster}-poster`])
    expect(items.find((post) => post.id === withPhoto.id)?.posterUrls).toEqual([])
  })
})
