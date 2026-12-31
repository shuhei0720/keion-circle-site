import { readVideoSeconds } from '@/features/media/upload/video-length'
import { takePhotos } from '@/features/youtube/thumbnail/take-photos'
import { callUploads, uploadToYouTube } from '../youtube-upload'

jest.mock('@/features/youtube/thumbnail/take-photos')
jest.mock('@/features/media/upload/video-length')

const MB = 1024 * 1024
const original = { fetch: global.fetch, xhr: global.XMLHttpRequest }

type Put = { range: string | null; type: string | null; body: File | ArrayBuffer }

type Answers = { short?: { at: number; bytes: number; cut: boolean }; refused?: { at: number; times: number }; notReady?: number; unread?: number; turnedDown?: string }

/**
 * YouTube とサイトの受け口の代わり。全部届くまでは「続きがある」（308）と答え、どこまで届いたかを聞かれたら答える
 * @param short 何回目の送信で、何バイトしか受け取らないか。cut なら、答えずに通信を切る
 * @param refused 何回目から何回、ログインしていないと答えるか（どこまで届いたかを聞かれた回数で数える）
 * @param notReady 記録を頼まれたとき、はじめの何回、「まだ出そろっていない」（503）と答えるか
 * @param unread 記録を頼まれたとき、はじめの何回、「できた」（200）と答えたあと、中身を渡す途中で切れるか
 * @param turnedDown 記録を頼まれたとき、この文で断る（400）
 */
function receive(size: number, { short, refused, notReady = 0, unread = 0, turnedDown }: Answers = {}): Put[] {
  const puts: Put[] = []
  let arrived = 0
  let checks = 0
  let registers = 0
  class Sent {
    upload = {}
    status = 0
    responseText = ''
    headers = new Headers()
    onload = () => {}
    onerror = () => {}
    open() {}
    abort() {}
    setRequestHeader(name: string, value: string) {
      this.headers.set(name, value)
    }
    send(body: File | ArrayBuffer) {
      puts.push({ range: this.headers.get('Content-Range'), type: this.headers.get('Content-Type'), body })
      const isShort = puts.length === short?.at
      arrived += isShort ? short!.bytes : body instanceof ArrayBuffer ? body.byteLength : body.size
      if (isShort && short!.cut) return this.onerror()
      this.status = arrived < size ? 308 : 200
      this.responseText = arrived < size ? '' : JSON.stringify({ id: 'abcdefghijk' })
      this.onload()
    }
  }
  global.XMLHttpRequest = Sent as unknown as typeof XMLHttpRequest
  global.fetch = jest.fn(async (_url: unknown, init: RequestInit) => {
    const { action } = JSON.parse(init.body as string) as { action: 'start' | 'check' | 'register' }
    if (action === 'check') checks += 1
    if (action === 'check' && refused && checks >= refused.at && checks < refused.at + refused.times) return { ok: false, status: 401, json: async () => ({ error: 'ログインが必要です' }) }
    if (action === 'register') registers += 1
    if (action === 'register' && registers <= notReady) return { ok: false, status: 503, json: async () => ({ error: 'まだ出そろっていません' }) }
    if (action === 'register' && registers <= unread) return { ok: true, status: 200, json: () => Promise.reject(new TypeError('Load failed')) }
    if (action === 'register' && turnedDown) return { ok: false, status: 400, json: async () => ({ error: turnedDown }) }
    const answers = { start: { uploadUrl: 'https://upload' }, check: { state: 'sending', next: arrived }, register: { url: 'watch' } }
    return { ok: true, status: 200, json: async () => answers[action] }
  }) as unknown as typeof fetch
  return puts
}

/** 通知を受け取る sw.js が動いているか */
const setServiceWorker = (on: boolean) => Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: on ? {} : null } })

/** 読んだものが、ファイルのどこから始まるか */
const startsAt = new WeakMap<object, number>()

/** 中身を持たない、大きさだけのファイル */
function fileOf(size: number, read = async (length: number) => new ArrayBuffer(length)): File {
  const slice = (from: number, to: number) => ({
    arrayBuffer: async () => {
      const bytes = await read(to - from)
      startsAt.set(bytes, from)
      return bytes
    },
  })
  return Object.defineProperties(new File([], '練習.mp4', { type: 'video/mp4' }), { size: { value: size }, slice: { value: slice } })
}

const upload = (file: File, signal = new AbortController().signal) => uploadToYouTube(file, { signal })

/** 送った範囲と、実際に送った中身が合っているか。合っていれば、範囲の始まりと長さを返す */
const pieces = (puts: Put[], size: number) =>
  puts.map(({ range, body }) => {
    const [from, end, total] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range!)!.slice(1).map(Number)
    expect(total).toBe(size)
    expect(startsAt.get(body)).toBe(from)
    expect((body as ArrayBuffer).byteLength).toBe(end - from + 1)
    return [from, end - from + 1]
  })

beforeEach(() => {
  jest.mocked(readVideoSeconds).mockResolvedValue(60)
  jest.mocked(takePhotos).mockResolvedValue(null)
})

afterEach(() => {
  jest.useRealTimers()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  global.fetch = original.fetch
  global.XMLHttpRequest = original.xhr
})

describe('YouTube へ送る中身', () => {
  it.each([
    ['service worker が動いていない画面', () => setServiceWorker(false)],
    ['service worker の無いブラウザ', () => {}],
  ])('%sでは、選んだファイルを1回でそのまま送る', async (_name, prepare) => {
    prepare()
    const file = fileOf(70 * MB)
    const puts = receive(file.size)
    await upload(file)
    expect(puts).toEqual([{ range: null, type: null, body: file }])
    expect(puts[0].body).toBe(file)
  })

  it('service worker が動いている画面では、メモリに読んで 32MB ずつ送る', async () => {
    setServiceWorker(true)
    const file = fileOf(70 * MB)
    const puts = receive(file.size)
    await upload(file)
    expect(pieces(puts, file.size)).toEqual([
      [0, 32 * MB],
      [32 * MB, 32 * MB],
      [64 * MB, 6 * MB],
    ])
    expect(puts.map(({ type }) => type)).toEqual(['video/mp4', 'video/mp4', 'video/mp4'])
  })

  it.each([
    ['分けて送る途中で切れた', true],
    ['続きがあると言われたのに、一部しか届いていなかった', false],
  ])('%sら、届いた所から、続きを 32MB までずつ送る', async (_name, cut) => {
    jest.useFakeTimers()
    setServiceWorker(true)
    const file = fileOf(100 * MB)
    const puts = receive(file.size, { short: { at: 2, bytes: 11 * MB + 256 * 1024, cut } })
    const sent = upload(file)
    await jest.advanceTimersByTimeAsync(1000)
    await sent
    const middle = 43 * MB + 256 * 1024
    expect(pieces(puts, file.size)).toEqual([
      [0, 32 * MB],
      [32 * MB, 32 * MB],
      [middle, 32 * MB],
      [middle + 32 * MB, 100 * MB - middle - 32 * MB],
    ])
  })

  it('ちょうど 32MB なら1回、1バイト多ければ2回で送る', async () => {
    setServiceWorker(true)
    const just = receive(32 * MB)
    await upload(fileOf(32 * MB))
    expect(just.map(({ range, body }) => [range, startsAt.get(body)])).toEqual([[null, 0]])

    const over = receive(32 * MB + 1)
    await upload(fileOf(32 * MB + 1))
    expect(pieces(over, 32 * MB + 1)).toEqual([
      [0, 32 * MB],
      [32 * MB, 1],
    ])
  })

  it.each<[string, () => Promise<ArrayBuffer>]>([
    ['失敗した', () => Promise.reject(new DOMException('読めない', 'NotReadableError'))],
    ['途中までしか読めなかった', async () => new ArrayBuffer(1)],
    ['終わらない', () => new Promise(() => {})],
  ])('メモリに読むのが%sときは、読み直す。3回だめなら、選び直すように伝える', async (_name, fail) => {
    jest.useFakeTimers()
    setServiceWorker(true)
    const read = jest.fn(async (length: number) => new ArrayBuffer(length))
    const file = fileOf(40 * MB, read)

    read.mockImplementationOnce(fail).mockImplementationOnce(fail)
    const puts = receive(file.size)
    const twice = upload(file)
    await jest.advanceTimersByTimeAsync(123_000)
    await expect(twice).resolves.toMatchObject({ url: 'watch' })
    expect(pieces(puts, file.size)).toHaveLength(2)

    read.mockImplementation(fail)
    const none = receive(file.size)
    const failed = expect(upload(file)).rejects.toMatchObject({ name: 'UploadError', message: expect.stringContaining('選び直して') })
    await jest.advanceTimersByTimeAsync(183_000)
    await failed
    expect(none).toEqual([])
  })

  it('途中で2回までログインしていないと言われても、聞き直して続きを送る。3回続いたらやめる', async () => {
    jest.useFakeTimers()
    setServiceWorker(true)
    const file = fileOf(100 * MB)
    const puts = receive(file.size, { refused: { at: 2, times: 2 } })
    const sent = upload(file)
    await jest.advanceTimersByTimeAsync(3000)
    await expect(sent).resolves.toMatchObject({ url: 'watch' })
    expect(pieces(puts, file.size)).toHaveLength(4)

    receive(file.size, { refused: { at: 2, times: 3 } })
    const failed = expect(upload(file)).rejects.toThrow('ログインが必要です')
    await jest.advanceTimersByTimeAsync(3000)
    await failed
  })

  it('ログインしていないと言われる間に、ほかの失敗がはさまったら、数え直す', async () => {
    jest.useFakeTimers()
    const statuses = [401, 500, 401, 500, 401, 200]
    global.fetch = jest.fn(async () => {
      const status = statuses.shift()!
      return { ok: status === 200, status, json: async () => (status === 200 ? { state: 'gone' } : { error: 'だめ' }) }
    }) as unknown as typeof fetch
    const called = callUploads({ action: 'check' }, new AbortController().signal)
    await jest.advanceTimersByTimeAsync(31_000)
    await expect(called).resolves.toEqual({ state: 'gone' })
  })

  it('メモリに読んでいる間に中止したら、終わるのを待たずにやめる', async () => {
    setServiceWorker(true)
    const controller = new AbortController()
    const file = fileOf(70 * MB, () => {
      controller.abort()
      return new Promise(() => {})
    })
    const puts = receive(file.size)
    await expect(upload(file, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(puts).toEqual([])
  })
})

describe('送り終えた動画の記録を頼む', () => {
  const registers = () => jest.mocked(global.fetch).mock.calls.filter(([, init]) => (JSON.parse(init!.body as string) as { action: string }).action === 'register').length

  it('上げた直後で「まだ出そろっていない」と言われている間は、間をあけて頼み直す', async () => {
    jest.useFakeTimers()
    const file = fileOf(MB)
    receive(file.size, { notReady: 2 })
    const sent = upload(file)
    await jest.advanceTimersByTimeAsync(3000)
    await expect(sent).resolves.toMatchObject({ url: 'watch' })
    expect(registers()).toBe(3)
  })

  it('2分ほど頼み直しても出そろわなければ、選び直しではなく「動画の管理」を案内する', async () => {
    jest.useFakeTimers()
    const file = fileOf(MB)
    receive(file.size, { notReady: 100 })
    const failed = expect(upload(file)).rejects.toThrow('受け付けが終わりません')
    await jest.advanceTimersByTimeAsync(121_000)
    await failed
    expect(registers()).toBe(9)
  })

  it('「できた」という応答が途中で切れて読めなかったときも、頼み直す（記録は済んでいる。あきらめると、同じ動画を選び直させる）', async () => {
    jest.useFakeTimers()
    const file = fileOf(MB)
    receive(file.size, { unread: 1 })
    const sent = upload(file)
    await jest.advanceTimersByTimeAsync(1000)
    await expect(sent).resolves.toMatchObject({ url: 'watch' })
    expect(registers()).toBe(2)
  })

  it('断られたときは、頼み直さずに、断られた理由をそのまま出す', async () => {
    const file = fileOf(MB)
    receive(file.size, { turnedDown: 'このサイトから上げた動画ではありません' })
    await expect(upload(file)).rejects.toThrow('このサイトから上げた動画ではありません')
    expect(registers()).toBe(1)
  })
})
