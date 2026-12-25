import { buildNoticeEmail, sendNotice, siteBaseUrl } from '@/lib/notifications'

const batchSend = jest.fn()
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ batch: { send: batchSend } })),
}))

const notice = { subject: '新しい活動報告「定期練習」', lines: ['活動報告が公開されました。', '1行目\n2行目'], linkLabel: '活動報告を読む', path: '/posts/p1' }

describe('buildNoticeEmail', () => {
  it('リンクは一覧ではなく、その内容のページを指す', () => {
    const mail = buildNoticeEmail(notice, '高橋 翔', 'https://example.com')
    expect(mail.text).toContain('https://example.com/posts/p1')
    expect(mail.html).toContain('href="https://example.com/posts/p1"')
  })

  it('宛名を入れる。名前が無ければ「メンバー」', () => {
    expect(buildNoticeEmail(notice, '高橋 翔', 'https://example.com').text.startsWith('高橋 翔 さん')).toBe(true)
    expect(buildNoticeEmail(notice, null, 'https://example.com').text.startsWith('メンバー さん')).toBe(true)
    expect(buildNoticeEmail(notice, '  ', 'https://example.com').text.startsWith('メンバー さん')).toBe(true)
  })

  it('HTML 版では、入力された文字をタグとして解釈させない', () => {
    const mail = buildNoticeEmail({ ...notice, lines: ['<script>alert(1)</script> & "引用"'] }, '<b>太字</b>', 'https://example.com')
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).not.toContain('<b>太字</b>')
    expect(mail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;引用&quot;')
  })

  it('通知を止める場所（マイページ）を案内する', () => {
    expect(buildNoticeEmail(notice, null, 'https://example.com').text).toContain('https://example.com/profile')
  })
})

describe('siteBaseUrl', () => {
  const original = { ...process.env }
  afterEach(() => {
    process.env = { ...original }
  })

  it('末尾のスラッシュを落とす', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://example.com/'
    expect(siteBaseUrl()).toBe('https://example.com')
  })
})

describe('sendNotice', () => {
  const original = { ...process.env }
  const recipients = Array.from({ length: 101 }, (_, i) => ({ email: `m${i}@example.com`, name: `メンバー${i}` }))
  let errorSpy: jest.SpyInstance

  beforeEach(() => {
    batchSend.mockReset()
    process.env.RESEND_API_KEY = 're_live_key'
    jest.spyOn(console, 'log').mockImplementation(() => {})
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    process.env = { ...original }
    jest.restoreAllMocks()
  })

  it('100通ずつまとめて送る（101人なら2回）', async () => {
    batchSend.mockResolvedValue({ data: {}, error: null })

    const result = await sendNotice(recipients, notice)

    expect(batchSend).toHaveBeenCalledTimes(2)
    expect(batchSend.mock.calls[0][0]).toHaveLength(100)
    expect(batchSend.mock.calls[1][0]).toHaveLength(1)
    expect(result).toEqual({ sent: 101, failed: 0 })
  })

  it('宛先が居なければ送らない', async () => {
    expect(await sendNotice([], notice)).toEqual({ sent: 0, failed: 0 })
    expect(batchSend).not.toHaveBeenCalled()
  })

  it.each([undefined, '', 're_dev_dummy_key_for_local_development', 're_test_dummy_key_for_ci'])('送信用の鍵が %p の環境では送らない', async (key) => {
    if (key === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = key

    expect(await sendNotice(recipients, notice)).toEqual({ sent: 0, failed: 0 })
    expect(batchSend).not.toHaveBeenCalled()
  })

  it('送信に失敗しても例外を投げず、失敗した数を返す。ログに宛先を出さない', async () => {
    batchSend.mockResolvedValueOnce({ data: null, error: { message: 'rate limited' } }).mockRejectedValueOnce(new Error('network'))

    const result = await sendNotice(recipients, notice)

    expect(result).toEqual({ sent: 0, failed: 101 })
    const logged = errorSpy.mock.calls.map((call) => call[0]).join('\n')
    expect(logged).toContain('rate limited')
    expect(logged).not.toContain('@example.com')
  })
})
