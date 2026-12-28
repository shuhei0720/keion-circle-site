import type { MoveStep } from '../../youtube.types'
import { runMove, type MoveSession } from '../youtube-move'

const SIZE = 100
const sending = (sent: number, uploadUrl = 'u1'): MoveStep => ({ state: 'sending', uploadUrl, sent, size: SIZE })

/** 決めた順に返事をするサーバー。最後の返事は、何度でも返す */
function setup(replies: MoveStep[], session: MoveSession = { uploadUrl: null }) {
  const asked: (string | null)[] = []
  const waits: number[] = []
  const sent: number[] = []
  const controller = new AbortController()
  const run = () =>
    runMove(
      {
        step: async (uploadUrl) => {
          asked.push(uploadUrl)
          return replies.length > 1 ? replies.shift()! : replies[0]
        },
        wait: async (ms) => void waits.push(ms),
      },
      session,
      controller.signal,
      (bytes) => void sent.push(bytes)
    )
  return { run, asked, waits, sent, controller, session }
}

describe('保存した動画を YouTube へ移す', () => {
  it('終わるまで、前の回の送信用 URL で頼み続ける。進んでいる間は待たない', async () => {
    const { run, asked, waits, sent } = setup([sending(0), sending(40), sending(80), { state: 'done' }])
    await run()
    expect(asked).toEqual([null, 'u1', 'u1', 'u1'])
    expect(sent).toEqual([0, 40, 80])
    expect(waits).toEqual([])
  })

  it('全部届いたのに終わらないときは、間をあけて聞き直す', async () => {
    const { run, waits } = setup([sending(0), sending(SIZE), sending(SIZE), sending(SIZE), { state: 'done' }])
    await run()
    expect(waits).toEqual([2000, 4000])
  })

  it('進まないままなら、あきらめる', async () => {
    const { run, asked } = setup([sending(0)])
    await expect(run()).rejects.toMatchObject({ message: expect.stringContaining('進みません'), retryable: false })
    expect(asked).toHaveLength(9)
  })

  it('全部届いていれば、待てば終わる失敗にする。はじめから送り直させない', async () => {
    await expect(setup([sending(SIZE - 1)]).run()).rejects.toMatchObject({ retryable: false })
    await expect(setup([sending(SIZE)]).run()).rejects.toMatchObject({ retryable: true })
  })

  it('送信用 URL の期限が切れたら、はじめから送り直す。続けて切れたらあきらめる', async () => {
    const once = setup([sending(0), sending(40), { state: 'gone' }, sending(0, 'u2'), sending(SIZE, 'u2'), { state: 'done' }])
    await once.run()
    expect(once.asked).toEqual([null, 'u1', 'u1', null, 'u2', 'u2'])
    const always = setup([{ state: 'gone' }])
    await expect(always.run()).rejects.toThrow('進みません')
    expect(always.asked).toHaveLength(3)
  })

  it('途中で失敗しても、やり直すと続きから送る', async () => {
    const failed = setup([sending(0), sending(40)])
    const step = failed.run()
    failed.controller.abort()
    await expect(step).rejects.toThrow()
    expect(failed.session).toEqual({ uploadUrl: 'u1' })
    const again = setup([sending(80), { state: 'done' }], failed.session)
    await again.run()
    expect(again.asked).toEqual(['u1', 'u1'])
  })

  it('中止したら、次を頼まない', async () => {
    const { run, asked, controller } = setup([sending(0)])
    controller.abort()
    await expect(run()).rejects.toThrow()
    expect(asked).toEqual([])
  })
})
