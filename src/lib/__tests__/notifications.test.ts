import { buildNoticeEmail, buildPushMessage, sendNotice, siteBaseUrl } from '@/lib/notifications'
import { sendPush } from '@/lib/push'
import { cutText } from '@/lib/text'

const batchSend = jest.fn()
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ batch: { send: batchSend } })),
}))

// 端末への送信は push.service の結合テストで確かめる。ここでは、メールと合わせた数だけを見る
jest.mock('@/lib/push', () => ({ sendPush: jest.fn() }))
const push = jest.mocked(sendPush)
const pushResult = (sent: string[] = [], failed: string[] = []) => ({ sent: new Set(sent), failed: new Set(failed) })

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

describe('buildPushMessage', () => {
  it('件名から、サイトの名前を外す。押すと、その内容のページが開く', () => {
    expect(buildPushMessage({ ...notice, subject: '【BOLD軽音】新しい活動報告「定期練習」' })).toEqual({ title: '新しい活動報告「定期練習」', body: '活動報告が公開されました。\n1行目\n2行目', path: '/posts/p1' })
  })

  it('長い本文は、途中までにする。いちばん長い題名（100文字）でも、配信元に断られない大きさに収まる', () => {
    const message = buildPushMessage({ ...notice, subject: `【BOLD軽音】日程調整の締切は12月31日(木)です「${'𠮷'.repeat(50)}」`, lines: ['あ'.repeat(5000)] })
    expect(message.body).toBe(cutText('あ'.repeat(5000), 150))
    // 暗号にする前の中身の上限（RFC 8291）
    expect(Buffer.byteLength(JSON.stringify(message))).toBeLessThan(3993)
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
  const recipients = Array.from({ length: 101 }, (_, i) => ({ id: `u${i}`, email: `m${i}@example.com`, name: `メンバー${i}` }))
  let errorSpy: jest.SpyInstance

  beforeEach(() => {
    batchSend.mockReset()
    push.mockReset().mockResolvedValue(pushResult())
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
    expect(result).toEqual({ sent: 101, failed: [] })
  })

  it('宛先が居なければ送らない', async () => {
    expect(await sendNotice([], notice)).toEqual({ sent: 0, failed: [] })
    expect(batchSend).not.toHaveBeenCalled()
  })

  it.each([undefined, '', 're_dev_dummy_key_for_local_development', 're_test_dummy_key_for_ci'])('送信用の鍵が %p の環境では送らない', async (key) => {
    if (key === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = key

    expect(await sendNotice(recipients, notice)).toEqual({ sent: 0, failed: [] })
    expect(batchSend).not.toHaveBeenCalled()
  })

  it('送信に失敗しても例外を投げず、失敗した数を返す。ログに宛先を出さない', async () => {
    batchSend.mockResolvedValueOnce({ data: null, error: { message: 'rate limited' } }).mockRejectedValueOnce(new Error('network'))

    const result = await sendNotice(recipients, notice)

    expect(result).toEqual({ sent: 0, failed: recipients.map(({ id }) => id) })
    const logged = errorSpy.mock.calls.map((call) => call[0]).join('\n')
    expect(logged).toContain('rate limited')
    expect(logged).not.toContain('@example.com')
  })

  it('メールを止めている人には、通知だけを送る。その人だけの行は、通知にも入れる', async () => {
    batchSend.mockResolvedValue({ data: {}, error: null })
    push.mockResolvedValue(pushResult(['muted']))
    const people = [{ id: 'mail', email: 'mail@example.com', name: 'メール' }, { id: 'muted', email: null, name: '通知だけ', lines: ['金額: 500円'] }]
    expect(await sendNotice(people, notice)).toEqual({ sent: 2, failed: [] })
    expect(batchSend.mock.calls[0][0].map((mail: { to: string }) => mail.to)).toEqual(['mail@example.com'])
    expect(push.mock.calls[0][0].get('muted')?.body).toMatch(/^金額: 500円\n/)
    expect(push.mock.calls[0][0].get('mail')?.body).not.toContain('500円')
  })

  it('メールと通知の、どちらかが届けば「届いた」と数える。どちらも無い人は数えない', async () => {
    batchSend.mockResolvedValue({ data: null, error: { message: 'daily limit' } })
    push.mockResolvedValue(pushResult(['a'], ['b', 'c']))
    const people = ['a', 'b', 'c', 'd'].map((id) => ({ id, email: id === 'a' || id === 'b' ? `${id}@example.com` : null, name: id }))
    expect(await sendNotice(people, notice)).toEqual({ sent: 1, failed: ['b', 'c'] })
  })
})
