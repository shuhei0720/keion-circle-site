/** @jest-environment node */
import { deleteVideo, getUploadState, revokeToken, startUpload, uploadEndpoints } from '../youtube-api'

const fetchMock = jest.fn<Promise<Response>, [string | URL, RequestInit?]>()
const reply = (status: number, body: unknown = null, headers: Record<string, string> = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers })

describe('YouTube への通信', () => {
  const before = global.fetch
  beforeEach(() => {
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
  })
  afterAll(() => {
    global.fetch = before
  })

  it('動画を受け付ける場所は YouTube だけにする。代役を指せるのは、この端末のときだけ', () => {
    const before = process.env.YOUTUBE_DEV_ENDPOINT
    const youtube = ['https://www.googleapis.com/upload/youtube/v3/videos', 'https://youtube.googleapis.com/upload/youtube/v3/videos']
    try {
      delete process.env.YOUTUBE_DEV_ENDPOINT
      expect(uploadEndpoints()).toEqual(youtube)
      process.env.YOUTUBE_DEV_ENDPOINT = 'https://localhost.example.com'
      expect(uploadEndpoints()).toEqual(youtube)
      process.env.YOUTUBE_DEV_ENDPOINT = 'http://localhost:3901/youtube'
      expect(uploadEndpoints()).toEqual(['http://localhost:3901/youtube/upload/v3/videos'])
    } finally {
      if (before === undefined) delete process.env.YOUTUBE_DEV_ENDPOINT
      else process.env.YOUTUBE_DEV_ENDPOINT = before
    }
  })

  it('もう無い動画を消すのは成功にし、権限が無いときは失敗にする', async () => {
    fetchMock.mockResolvedValueOnce(reply(204))
    await expect(deleteVideo('t', 'abc12345')).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(reply(404, { error: { errors: [{ reason: 'videoNotFound' }] } }))
    await expect(deleteVideo('t', 'abc12345')).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(reply(403, { error: { errors: [{ reason: 'forbidden' }] } }))
    await expect(deleteVideo('t', 'abc12345')).rejects.toMatchObject({ status: 403, reason: 'forbidden' })
  })

  it('鍵の取り消しを断られたら、失敗にする', async () => {
    fetchMock.mockResolvedValueOnce(reply(200))
    await expect(revokeToken('r')).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(reply(503))
    await expect(revokeToken('r')).rejects.toMatchObject({ status: 503 })
  })

  it('必ず限定公開で上げる', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, null, { location: 'https://example.test/session' }))
    const url = await startUpload('t', { text: { title: '題名', description: '', tags: [] }, size: 10, type: 'video/mp4', origin: 'https://site.test' })
    expect(url).toBe('https://example.test/session')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ status: { privacyStatus: 'unlisted' } })
  })

  it('どこまで届いたかを、次に送る位置にする', async () => {
    fetchMock.mockResolvedValueOnce(reply(308, null, { range: 'bytes=0-1023' }))
    await expect(getUploadState('https://example.test/session', 5000)).resolves.toEqual({ state: 'sending', next: 1024 })
    fetchMock.mockResolvedValueOnce(reply(308))
    await expect(getUploadState('https://example.test/session', 5000)).resolves.toEqual({ state: 'sending', next: 0 })
    fetchMock.mockResolvedValueOnce(reply(200, { id: 'abc12345' }))
    await expect(getUploadState('https://example.test/session', 5000)).resolves.toEqual({ state: 'done', videoId: 'abc12345' })
    fetchMock.mockResolvedValueOnce(reply(404))
    await expect(getUploadState('https://example.test/session', 5000)).resolves.toEqual({ state: 'gone' })
    fetchMock.mockResolvedValueOnce(reply(503))
    await expect(getUploadState('https://example.test/session', 5000)).rejects.toMatchObject({ status: 503 })
  })
})
