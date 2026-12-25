import { PartUploader } from '../part-uploader'
import { UploadError } from '../upload-api'

const target = { key: 'videos/0000000000001-aaaaaaaaaaaa.mp4', uploadId: 'u1' }
const part = (partNumber: number, size = 4) => ({ partNumber, bytes: new Uint8Array(size) })
const signAll = async (numbers: number[]) => Object.fromEntries(numbers.map((n) => [n, `https://storage.example/part/${n}`]))

describe('PartUploader', () => {
  it('すべてのパートを送り、送った量を知らせる', async () => {
    const sent: string[] = []
    let bytes = 0
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: signAll,
      put: async (url) => {
        sent.push(url)
        return 200
      },
      onSent: (n) => (bytes += n),
    })
    for (let n = 1; n <= 5; n++) await uploader.add(part(n))
    await uploader.done()

    expect(sent.sort()).toEqual([1, 2, 3, 4, 5].map((n) => `https://storage.example/part/${n}`))
    expect(bytes).toBe(20)
  })

  it('同時に送るのは3つまで（それ以上は変換側を待たせる）', async () => {
    let running = 0
    let max = 0
    const releases: (() => void)[] = []
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: signAll,
      put: () =>
        new Promise<number>((resolve) => {
          running++
          max = Math.max(max, running)
          releases.push(() => {
            running--
            resolve(200)
          })
        }),
    })
    const adding = (async () => {
      for (let n = 1; n <= 8; n++) await uploader.add(part(n))
    })()
    // 送信を少しずつ終わらせる
    for (let i = 0; i < 8; i++) {
      while (releases.length === 0) await new Promise((r) => setTimeout(r, 1))
      releases.shift()!()
    }
    await adding
    await uploader.done()

    expect(max).toBe(3)
  })

  it('失敗したら間隔をあけてやり直し、送信用 URL も取り直す', async () => {
    const waits: number[] = []
    let signCalls = 0
    let attempts = 0
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: async (numbers) => {
        signCalls++
        return signAll(numbers)
      },
      put: async () => (++attempts < 3 ? 503 : 200),
      wait: async (ms) => {
        waits.push(ms)
      },
    })
    await uploader.add(part(1))
    await uploader.done()

    expect(attempts).toBe(3)
    expect(waits).toEqual([1000, 2000])
    expect(signCalls).toBe(3)
  })

  it('通信の例外（圏外など）でもやり直す', async () => {
    let attempts = 0
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: signAll,
      put: async () => {
        if (++attempts === 1) throw new TypeError('Failed to fetch')
        return 200
      },
      wait: async () => undefined,
    })
    await uploader.add(part(1))
    await uploader.done()

    expect(attempts).toBe(2)
  })

  it('何度やっても失敗するなら、利用者向けの文面で止める', async () => {
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: signAll,
      put: async () => 500,
      wait: async () => undefined,
    })
    await uploader.add(part(1)).catch(() => undefined)

    await expect(uploader.done()).rejects.toThrow(UploadError)
    await expect(uploader.add(part(2))).rejects.toThrow('通信が不安定')
  })

  it('送信用 URL を取る通信が切れただけなら、やり直す（1時間の動画を、1回の途切れで失敗にしない）', async () => {
    const waits: number[] = []
    let signCalls = 0
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: async (numbers) => {
        if (++signCalls <= 2) throw new UploadError('サーバーに接続できませんでした。', { retryable: true })
        return signAll(numbers)
      },
      put: async () => 200,
      wait: async (ms) => {
        waits.push(ms)
      },
    })
    await uploader.add(part(1))
    await uploader.done()

    expect(signCalls).toBe(3)
    expect(waits).toEqual([1000, 2000])
  })

  it('送信用 URL は、上限（1024 番）を超える番号まで先取りしない', async () => {
    const asked: number[][] = []
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: async (numbers) => {
        asked.push(numbers)
        return signAll(numbers)
      },
      put: async () => 200,
    })
    await uploader.add(part(1020))
    await uploader.done()

    expect(asked).toEqual([[1020, 1021, 1022, 1023, 1024]])
  })

  it('上限を超えるパートは、送らずに「大きすぎる」と伝える', async () => {
    let signCalls = 0
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: async (numbers) => {
        signCalls++
        return signAll(numbers)
      },
      put: async () => 200,
      wait: async () => undefined,
    })
    await uploader.add(part(1025)).catch(() => undefined)

    await expect(uploader.done()).rejects.toThrow('動画が大きすぎます')
    expect(signCalls).toBe(0)
  })

  it('送信用 URL の発行を断られたら、やり直さずに止める', async () => {
    let signCalls = 0
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: async () => {
        signCalls++
        throw new UploadError('動画が大きすぎます')
      },
      put: async () => 200,
      wait: async () => undefined,
    })
    await uploader.add(part(1)).catch(() => undefined)

    await expect(uploader.done()).rejects.toThrow('動画が大きすぎます')
    expect(signCalls).toBe(1)
  })

  it('中止されたら、やり直さずに止まる', async () => {
    const controller = new AbortController()
    let attempts = 0
    const uploader = new PartUploader(target, {
      signal: controller.signal,
      sign: signAll,
      put: async () => {
        attempts++
        controller.abort()
        throw new DOMException('aborted', 'AbortError')
      },
      wait: async () => undefined,
    })
    await uploader.add(part(1)).catch(() => undefined)

    await expect(uploader.done()).rejects.toThrow()
    expect(attempts).toBe(1)
  })

  it('送信用 URL は、先の番号の分までまとめて取る', async () => {
    const batches: number[][] = []
    const uploader = new PartUploader(target, {
      signal: new AbortController().signal,
      sign: async (numbers) => {
        batches.push(numbers)
        return signAll(numbers)
      },
      put: async () => 200,
    })
    await uploader.add(part(5))
    await uploader.done()
    await uploader.add(part(6))
    await uploader.done()

    expect(batches).toEqual([[5, 6, 7, 8, 9, 10, 11, 12]])
  })
})
