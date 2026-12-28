/** @jest-environment node */
import { deleteVideo, getOwnChannel, getStills, getUploadState, revokeToken, sendChunk, setThumbnail, startUpload, uploadEndpoints } from '../youtube-api'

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

  it.each([
    ['allowed', 'allowed'],
    ['eligible', 'eligible'],
    ['disallowed', 'disallowed'],
    ['longUploadsUnspecified', 'allowed'],
    [undefined, 'allowed'],
  ])('長い動画を上げられるか: YouTube が %s なら %s とみなす', async (longUploadsStatus, expected) => {
    fetchMock.mockResolvedValueOnce(reply(200, { items: [{ id: 'UC1', ...(longUploadsStatus ? { status: { longUploadsStatus } } : {}) }] }))
    await expect(getOwnChannel('t')).resolves.toMatchObject({ id: 'UC1', longUploads: expected })
    expect(String(fetchMock.mock.calls[0][0])).toContain('status')
  })

  it('もう無い動画を消すのは成功にし、権限が無いときは失敗にする', async () => {
    fetchMock.mockResolvedValueOnce(reply(204))
    await expect(deleteVideo('t', 'abc12345')).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(reply(404, { error: { errors: [{ reason: 'videoNotFound' }] } }))
    await expect(deleteVideo('t', 'abc12345')).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(reply(403, { error: { errors: [{ reason: 'forbidden' }] } }))
    await expect(deleteVideo('t', 'abc12345')).rejects.toMatchObject({ status: 403, reason: 'forbidden' })
  })

  it('サムネは、画像をそのまま送る。断られたら、理由を伝える', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, {}))
    await expect(setThumbnail('t', 'abc12345', new Uint8Array([1, 2]))).resolves.toBeUndefined()
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=abc12345&uploadType=media')
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'image/jpeg' }, body: new Uint8Array([1, 2]) })
    fetchMock.mockResolvedValueOnce(reply(403, { error: { errors: [{ reason: 'forbidden' }] } }))
    await expect(setThumbnail('t', 'abc12345', new Uint8Array([1]))).rejects.toMatchObject({ status: 403, reason: 'forbidden' })
  })

  describe('動画の途中のコマ', () => {
    /** 大きさごとの返事 */
    const answer = (replies: Record<string, number>) => fetchMock.mockImplementation(async (url) => new Response('jpeg', { status: replies[/(maxres|hq)\d\.jpg$/.exec(String(url))![1]] }))

    it('大きいコマがあれば、それだけを使う', async () => {
      answer({ maxres: 200, hq: 200 })
      await expect(getStills('abc12345')).resolves.toHaveLength(3)
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([1, 2, 3].map((number) => `https://i.ytimg.com/vi/abc12345/maxres${number}.jpg`))
    })

    it('大きいコマが無ければ、小さいコマを使う。どちらも無ければ空', async () => {
      answer({ maxres: 404, hq: 200 })
      await expect(getStills('abc12345')).resolves.toHaveLength(3)
      answer({ maxres: 404, hq: 404 })
      await expect(getStills('abc12345')).resolves.toEqual([])
    })

    it('混んでいて断られたときは、小さいコマで済ませずに、失敗にする', async () => {
      answer({ maxres: 429, hq: 200 })
      await expect(getStills('abc12345')).rejects.toMatchObject({ status: 429 })
    })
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

  it('途中までのデータには、全体の中の位置を付ける。鍵は付けない', async () => {
    fetchMock.mockResolvedValueOnce(reply(308, null, { range: 'bytes=0-29' }))
    await expect(sendChunk('https://example.test/session', { start: 20, size: 50, type: 'video/quicktime', body: new Uint8Array(10) })).resolves.toEqual({ state: 'sending', next: 30 })
    const { headers } = fetchMock.mock.calls[0][1]!
    expect(headers).toEqual({ 'Content-Range': 'bytes 20-29/50', 'Content-Type': 'video/quicktime' })

    fetchMock.mockResolvedValueOnce(reply(201, { id: 'abc12345' }))
    await expect(sendChunk('https://example.test/session', { start: 30, size: 50, type: 'video/quicktime', body: new Uint8Array(20) })).resolves.toEqual({ state: 'done', videoId: 'abc12345' })
    fetchMock.mockResolvedValueOnce(reply(403, { error: { errors: [{ reason: 'uploadLimitExceeded' }] } }))
    await expect(sendChunk('https://example.test/session', { start: 0, size: 50, type: 'video/mp4', body: new Uint8Array(20) })).rejects.toMatchObject({ status: 403, reason: 'uploadLimitExceeded' })
  })

  it('サーバーから送る受け口には、開いているサイトを伝えない', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, null, { location: 'https://example.test/session' }))
    await startUpload('t', { text: { title: '題名', description: '', tags: [] }, size: 10, type: 'video/mp4' })
    expect(fetchMock.mock.calls[0][1]?.headers).not.toHaveProperty('Origin')
  })
})
