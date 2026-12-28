import { readVideoSeconds } from '@/features/media/upload/video-length'
import { takePhotos } from '@/features/youtube/thumbnail/take-photos'
import { uploadToYouTube } from '../youtube-upload'

// 動画を開けるのは本物のブラウザだけなので、取り出す所は差し替える（本物は E2E で通す）
jest.mock('@/features/youtube/thumbnail/take-photos')
jest.mock('@/features/media/upload/video-length')

const PHOTOS = { photos: ['abcd'], blurred: false, complete: true }
const video = new File(['movie'], '練習.mp4', { type: 'video/mp4' })
const original = { fetch: global.fetch, xhr: global.XMLHttpRequest }

/** YouTube への送信。すぐに送り終える */
class Sent {
  upload = {}
  status = 200
  responseText = JSON.stringify({ id: 'abcdefghijk' })
  onload = () => {}
  open() {}
  setRequestHeader() {}
  abort() {}
  send() {
    this.onload()
  }
}

/** サイトの受け口。届いた依頼を控える */
function answer(replies: Record<string, { status: number; body: unknown }> = {}) {
  const calls: Record<string, unknown>[] = []
  global.fetch = jest.fn(async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(init.body as string)
    calls.push(body)
    const { status, body: data } = replies[body.action] ?? { status: 200, body: { start: { uploadUrl: 'https://upload' }, register: { url: 'https://www.youtube.com/watch?v=abcdefghijk' }, photos: {} }[body.action as string] }
    return { ok: status < 400, status, json: async () => data }
  }) as unknown as typeof fetch
  return calls
}

const upload = (signal = new AbortController().signal) => uploadToYouTube(video, { signal })
const RESULT = { url: 'https://www.youtube.com/watch?v=abcdefghijk', bytes: 5 }

beforeEach(() => {
  global.XMLHttpRequest = Sent as unknown as typeof XMLHttpRequest
  jest.mocked(readVideoSeconds).mockResolvedValue(60)
  jest.mocked(takePhotos).mockResolvedValue(PHOTOS)
})

afterEach(() => {
  jest.useRealTimers()
  global.fetch = original.fetch
  global.XMLHttpRequest = original.xhr
})

describe('動画を送るときの、サムネ用の写真', () => {
  it('動画の記録が終わってから、写真を渡す', async () => {
    const calls = answer()
    await expect(upload()).resolves.toEqual(RESULT)
    expect(calls.map(({ action }) => action)).toEqual(['start', 'register', 'photos'])
    expect(calls.at(-1)).toEqual({ action: 'photos', videoId: 'abcdefghijk', ...PHOTOS })
  })

  it.each([
    ['取れなかった', () => jest.mocked(takePhotos).mockResolvedValue(null)],
    ['取る途中で失敗した', () => jest.mocked(takePhotos).mockRejectedValue(new Error('canvas'))],
  ])('写真が%sときは、渡さずに動画だけ送る', async (_name, prepare) => {
    prepare()
    const calls = answer()
    await expect(upload()).resolves.toEqual(RESULT)
    expect(calls.map(({ action }) => action)).toEqual(['start', 'register'])
  })

  it('写真を受け取ってもらえなくても、動画は送れたことにする', async () => {
    answer({ photos: { status: 400, body: { error: '写真の指定が正しくありません' } } })
    await expect(upload()).resolves.toEqual(RESULT)
  })

  it('写真が取り終わらないときは、45秒でやめる', async () => {
    jest.useFakeTimers()
    let stopped = false
    jest.mocked(takePhotos).mockImplementation((_file, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => (stopped = true) && reject(new Error('abort')))))
    const calls = answer()
    const done = jest.fn()
    void upload().then(done)
    await jest.advanceTimersByTimeAsync(44_999)
    expect([stopped, done.mock.calls.length]).toEqual([false, 0])
    await jest.advanceTimersByTimeAsync(1)
    expect(stopped).toBe(true)
    expect(done).toHaveBeenCalledWith(RESULT)
    expect(calls.map(({ action }) => action)).toEqual(['start', 'register'])
  })

  it('動画を送れなかったら、写真を取るのもやめる', async () => {
    let stopped = false
    jest.mocked(takePhotos).mockImplementation((_file, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => (stopped = true) && reject(new Error('abort')))))
    answer({ start: { status: 400, body: { error: 'YouTube の1日の上限に達しました。' } } })
    await expect(upload()).rejects.toThrow('1日の上限')
    expect(stopped).toBe(true)
  })
})
