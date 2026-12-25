import { log } from '@/lib/logging/logger'

describe('log', () => {
  let logSpy: jest.SpyInstance
  let errorSpy: jest.SpyInstance

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {})
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('名前と要約を 1 行の JSON で出す', () => {
    log.info('poll.decide', { userId: 'u1', pollId: 'p1' })

    const line = JSON.parse(logSpy.mock.calls[0][0])
    expect(line).toMatchObject({ level: 'info', name: 'poll.decide', userId: 'u1', pollId: 'p1' })
  })

  it.each(['password', 'resetToken', 'verifyLink', 'email', 'sessionToken', 'Authorization'])(
    '秘密値のキー %s は伏せ字にする',
    (key) => {
      log.info('auth.test', { [key]: 'ひみつの値' })

      expect(logSpy.mock.calls[0][0]).not.toContain('ひみつの値')
    }
  )

  it('オブジェクトや配列は丸ごと出さない', () => {
    log.info('notify.send', { recipients: ['a@example.com', 'b@example.com'], user: { name: '佐藤' } })

    const raw = logSpy.mock.calls[0][0]
    expect(raw).not.toContain('a@example.com')
    expect(raw).not.toContain('佐藤')
    expect(JSON.parse(raw).recipients).toBe('[2件]')
  })

  it('エラーは name / message / stack に整形して error に出す', () => {
    log.error('media.upload', new TypeError('切れました'), { key: 'videos/a.mp4' })

    const line = JSON.parse(errorSpy.mock.calls[0][0])
    expect(line.err).toMatchObject({ name: 'TypeError', message: '切れました' })
    expect(line.err.stack).toContain('TypeError')
    expect(line.key).toBe('videos/a.mp4')
  })

  it('Error 以外が投げられても記録できる', () => {
    log.error('media.upload', 'だめでした')

    expect(JSON.parse(errorSpy.mock.calls[0][0]).err).toEqual({ name: 'UnknownError', message: 'だめでした' })
  })
})
