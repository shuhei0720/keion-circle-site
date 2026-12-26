import { Resend } from 'resend'
import { mailSender } from '@/lib/mail'

jest.mock('resend', () => ({ Resend: jest.fn() }))

describe('mailSender', () => {
  const original = { ...process.env }
  afterEach(() => {
    process.env = { ...original }
  })

  it.each([undefined, '', 're_dev_x', 're_test_x'])('送信用の鍵が無ければ（%s）、送らない', (key) => {
    if (key === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = key
    expect(mailSender()).toBeNull()
  })

  it('送信元の設定が無くても、登録してあるドメインから送る', () => {
    process.env.RESEND_API_KEY = 're_live_key'
    delete process.env.RESEND_FROM_EMAIL
    expect(mailSender()?.from).toBe('noreply@bold-osaka-keion.fyi')
    process.env.RESEND_FROM_EMAIL = 'info@example.com'
    expect(mailSender()?.from).toBe('info@example.com')
  })

  it('貼り付けたときに混ざった改行を、鍵から取り除く（そのまま使うと、鍵の入ったエラーが記録に残る）', () => {
    process.env.RESEND_API_KEY = 're_live_key\n'
    mailSender()
    expect(Resend).toHaveBeenLastCalledWith('re_live_key')
  })
})
