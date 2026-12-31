import { UploadError } from '@/features/media/upload/upload-api'
import { runUpload, type SendResult, type Transport } from '../youtube-upload'

type Check = Awaited<ReturnType<Transport['check']>>

function setup(sends: SendResult[], checks: Check[] = []) {
  const from: number[] = []
  const waits: number[] = []
  const transport: Transport = {
    start: async () => ({ uploadUrl: 'https://upload' }),
    send: async (_url, offset) => {
      from.push(offset)
      return sends.length > 1 ? sends.shift()! : sends[0]
    },
    check: async () => (checks.length > 1 ? checks.shift()! : checks[0]),
    register: async (id) => ({ url: `watch:${id}` }),
    wait: async (ms) => void waits.push(ms),
  }
  const phases: string[] = []
  const controller = new AbortController()
  const run = () => runUpload(1000, transport, controller.signal, (phase, bytes) => phases.push(`${phase}:${bytes}`))
  return { run, from, waits, phases, transport, controller }
}

describe('YouTube へ送る手順', () => {
  it('1回で送り終えたら、記録して URL を返す', async () => {
    const { run, from, phases } = setup([{ kind: 'done', videoId: 'abc' }])
    await expect(run()).resolves.toBe('watch:abc')
    expect(from).toEqual([0])
    expect(phases).toEqual(['checking:0', 'sending:0', 'finishing:1000'])
  })

  it('途中で切れたら、届いたところの続きから送る', async () => {
    const { run, from, waits } = setup([{ kind: 'lost' }, { kind: 'lost' }, { kind: 'done', videoId: 'abc' }], [{ state: 'sending', next: 256 }, { state: 'sending', next: 768 }])
    await expect(run()).resolves.toBe('watch:abc')
    expect(from).toEqual([0, 256, 768])
    expect(waits).toEqual([1000, 1000])
  })

  it('分けて送っていて続きがあるときは、届いた所から待たずに送る。届いていなければ、間をあける', async () => {
    const { run, from, waits } = setup([{ kind: 'more' }, { kind: 'more' }, { kind: 'more' }, { kind: 'done', videoId: 'abc' }], [{ state: 'sending', next: 400 }, { state: 'sending', next: 400 }, { state: 'sending', next: 800 }])
    await expect(run()).resolves.toBe('watch:abc')
    expect(from).toEqual([0, 400, 400, 800])
    expect(waits).toEqual([2000])
  })

  it('送り終えていて応答だけが届かなかったときは、送り直さない', async () => {
    const { run, from } = setup([{ kind: 'lost' }], [{ state: 'done', videoId: 'xyz' }])
    await expect(run()).resolves.toBe('watch:xyz')
    expect(from).toEqual([0])
  })

  it('1バイトも進まない失敗が続いたら、間隔を広げてやり直したあとにあきらめる', async () => {
    const { run, from, waits } = setup([{ kind: 'lost' }], [{ state: 'sending', next: 0 }])
    await expect(run()).rejects.toMatchObject({ name: 'UploadError', message: expect.stringContaining('通信が不安定') })
    expect(from).toHaveLength(8)
    expect(waits).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000])
  })

  it('少しでも進んでいれば、何回切れてもあきらめない', async () => {
    const checks: Check[] = Array.from({ length: 30 }, (_, i) => ({ state: 'sending', next: (i + 1) * 10 }))
    const { run, from } = setup([...Array.from({ length: 30 }, () => ({ kind: 'lost' as const })), { kind: 'done', videoId: 'abc' }], checks)
    await expect(run()).resolves.toBe('watch:abc')
    expect(from).toHaveLength(31)
  })

  it('圏外が続いて、届いた分を聞けない間は送らない。つながったら、届いたところの続きから送る', async () => {
    const offline = new UploadError('圏外', { retryable: true })
    const { run, from, transport } = setup([{ kind: 'lost' }, { kind: 'done', videoId: 'abc' }])
    transport.check = jest.fn<Promise<Check>, []>().mockRejectedValueOnce(offline).mockRejectedValueOnce(offline).mockResolvedValueOnce({ state: 'sending', next: 500 })
    await expect(run()).resolves.toBe('watch:abc')
    expect(from).toEqual([0, 500])
  })

  it('聞けない失敗が続いたらあきらめる。やり直しても直らない失敗なら、すぐに止める', async () => {
    const never = setup([{ kind: 'lost' }])
    const check = jest.fn(async (): Promise<Check> => {
      throw new UploadError('圏外', { retryable: true })
    })
    never.transport.check = check
    await expect(never.run()).rejects.toThrow('通信が不安定')
    expect(check).toHaveBeenCalledTimes(8)
    expect(never.from).toEqual([0])

    const refused = setup([{ kind: 'lost' }])
    refused.transport.check = async () => {
      throw new UploadError('断られた')
    }
    await expect(refused.run()).rejects.toThrow('断られた')
  })

  it('圏外が長く続いても、あきらめる前につながれば送る。進んでいなくても同じ', async () => {
    const offline = new UploadError('圏外', { retryable: true })
    const { run, from, transport } = setup([{ kind: 'lost' }, { kind: 'done', videoId: 'abc' }])
    const check = jest.fn<Promise<Check>, []>()
    for (let i = 0; i < 7; i += 1) check.mockRejectedValueOnce(offline)
    transport.check = check.mockResolvedValueOnce({ state: 'sending', next: 0 })
    await expect(run()).resolves.toBe('watch:abc')
    expect(from).toEqual([0, 0])
  })

  it('全部届いたと分かったあとに圏外が続いたら、選び直しではなく「動画の管理」を案内する', async () => {
    const { run, transport } = setup([{ kind: 'lost' }])
    transport.check = jest.fn<Promise<Check>, []>().mockResolvedValueOnce({ state: 'sending', next: 1000 }).mockRejectedValue(new UploadError('圏外', { retryable: true }))
    await expect(run()).rejects.toThrow('受け付けが終わりません')
  })

  it('送り終えたあと、記録を頼めないままやり直しが尽きたら、選び直しではなく「動画の管理」を案内する', async () => {
    const { run, transport } = setup([{ kind: 'done', videoId: 'abc' }])
    transport.register = async () => Promise.reject(new UploadError('サーバーに接続できませんでした。通信状態を確認してください。', { retryable: true }))
    await expect(run()).rejects.toThrow('受け付けが終わりません')
  })

  it('記録を断られたとき（このサイトの動画ではない、など）と、中止したときは、理由をそのまま伝える', async () => {
    const refused = setup([{ kind: 'done', videoId: 'abc' }])
    refused.transport.register = async () => Promise.reject(new UploadError('このサイトから上げた動画ではありません'))
    await expect(refused.run()).rejects.toThrow('このサイトから上げた動画ではありません')

    const stopped = setup([{ kind: 'done', videoId: 'abc' }])
    stopped.transport.register = async () => {
      stopped.controller.abort()
      throw new UploadError('サーバーに接続できませんでした。', { retryable: true })
    }
    await expect(stopped.run()).rejects.toThrow('サーバーに接続できませんでした。')
  })

  it('全部届いているのに終わっていないときは、送り直さずに待つ。最後の1バイトが残っていれば送る', async () => {
    const { run, from } = setup([{ kind: 'lost' }], [{ state: 'sending', next: 1000 }, { state: 'sending', next: 1000 }, { state: 'done', videoId: 'abc' }])
    await expect(run()).resolves.toBe('watch:abc')
    expect(from).toEqual([0])

    // いつまでも終わらないときは、送り直しではなく「動画の管理」を案内する
    const endless = setup([{ kind: 'lost' }], [{ state: 'sending', next: 1000 }])
    await expect(endless.run()).rejects.toThrow('受け付けが終わりません')
    expect(endless.from).toEqual([0])

    const last = setup([{ kind: 'lost' }, { kind: 'done', videoId: 'abc' }], [{ state: 'sending', next: 999 }])
    await expect(last.run()).resolves.toBe('watch:abc')
    expect(last.from).toEqual([0, 999])
  })

  it('受け口の期限が切れていたら、選び直すように伝える', async () => {
    await expect(setup([{ kind: 'gone' }]).run()).rejects.toMatchObject({ message: expect.stringContaining('選び直して') })
    await expect(setup([{ kind: 'lost' }], [{ state: 'gone' }]).run()).rejects.toMatchObject({ message: expect.stringContaining('選び直して') })
  })

  it('中止したら、続きを送らない', async () => {
    const { run, from, controller, transport } = setup([{ kind: 'lost' }], [{ state: 'sending', next: 10 }])
    transport.check = async () => {
      controller.abort()
      return { state: 'sending', next: 10 }
    }
    await expect(run()).rejects.toMatchObject({ name: 'AbortError' })
    expect(from).toEqual([0])
  })
})
