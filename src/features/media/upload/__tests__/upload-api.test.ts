import { UploadError, uploadImageBlob, withRetry } from '../upload-api'

const lost = () => new UploadError('サーバーに接続できませんでした。', { retryable: true })

describe('withRetry', () => {
  it('通信が切れたときは、間隔を広げながらやり直す', async () => {
    const waits: number[] = []
    let calls = 0
    const result = await withRetry(
      async () => {
        if (++calls < 4) throw lost()
        return 'ok'
      },
      { wait: async (ms) => void waits.push(ms) }
    )
    expect(result).toBe('ok')
    expect(calls).toBe(4)
    expect(waits).toEqual([1000, 2000, 4000])
  })

  it('やり直しても変わらない失敗（入力の誤り・権限なし）は、すぐに伝える', async () => {
    let calls = 0
    await expect(
      withRetry(
        async () => {
          calls++
          throw new UploadError('対応していない種類の動画です')
        },
        { wait: async () => undefined }
      )
    ).rejects.toThrow('対応していない種類の動画です')
    expect(calls).toBe(1)
  })

  it('決めた回数だけ試して、だめなら最後の失敗を伝える', async () => {
    let calls = 0
    await expect(
      withRetry(
        async () => {
          calls++
          throw lost()
        },
        { attempts: 3, wait: async () => undefined }
      )
    ).rejects.toThrow(UploadError)
    expect(calls).toBe(3)
  })

  it('利用者が中止したら、やり直さない', async () => {
    const controller = new AbortController()
    let calls = 0
    await expect(
      withRetry(
        async () => {
          calls++
          controller.abort()
          throw lost()
        },
        { signal: controller.signal, wait: async () => undefined }
      )
    ).rejects.toThrow()
    expect(calls).toBe(1)
  })

  it('UploadError 以外（プログラムの誤りなど）は、やり直さない', async () => {
    let calls = 0
    await expect(
      withRetry(
        async () => {
          calls++
          throw new TypeError('想定外')
        },
        { wait: async () => undefined }
      )
    ).rejects.toThrow('想定外')
    expect(calls).toBe(1)
  })
})

describe('uploadImageBlob', () => {
  const original = global.fetch
  afterEach(() => {
    jest.useRealTimers()
    global.fetch = original
  })

  it('通信が切れてやり直すときも、同じ写真を送る', async () => {
    jest.useFakeTimers()
    const sent: (File | null)[] = []
    global.fetch = jest.fn(async (_url: unknown, init: RequestInit) => {
      const form = init.body as FormData
      expect(form.get('purpose')).toBe('post')
      sent.push(form.get('file') as File)
      if (sent.length === 1) throw new TypeError('Load failed')
      return { ok: true, status: 200, json: async () => ({ url: '/storage/1.jpg' }) }
    }) as unknown as typeof fetch
    const uploading = uploadImageBlob(new Blob(['photo'], { type: 'image/jpeg' }), 'post')
    await jest.advanceTimersByTimeAsync(1000)
    await expect(uploading).resolves.toBe('/storage/1.jpg')
    expect(sent.map((file) => [file?.name, file?.size, file?.type])).toEqual([
      ['photo.jpg', 5, 'image/jpeg'],
      ['photo.jpg', 5, 'image/jpeg'],
    ])
  })
})
