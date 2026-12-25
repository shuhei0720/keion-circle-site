import { UploadError, withRetry } from '../upload-api'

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
