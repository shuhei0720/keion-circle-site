import { createHash } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { ValidationError } from '@/lib/errors'
import { rateLimitKey } from '@/lib/rate-limit'
import { cleanUpTestData, createTestUser, prisma, trackUser } from '@/test-support/integration'
import { MAILS_PER_DAY, MAIL_REQUESTS_PER_ADDRESS, RESEND_INTERVAL_MS } from '../auth.logic'
import { isLinkUsable, isPendingSignUp, requestPasswordReset, requestPasswordResetFromForm, resendVerification, setPasswordWithLink, signUp } from '../auth.service'

// メールの送信（外部サービス）だけを代役にする。送られた文面からリンクを取り出して、利用者と同じ道筋をたどる
const send = jest.fn()
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({ emails: { send } })),
}))

const now = new Date('2027-01-10T03:00:00Z')
const later = (ms: number) => new Date(now.getTime() + ms)
const HOUR = 60 * 60 * 1000
const MINUTE = 60 * 1000
const ADDRESS = '192.0.2.1'
const OTHER_ADDRESS = '192.0.2.2'
const MAIL_KEYS = ['mail-site:verify', 'mail-site:reset', rateLimitKey('mail-from', ADDRESS), rateLimitKey('mail-from', OTHER_ADDRESS)]

const clearMailCounts = () => prisma.rateLimit.deleteMany({ where: { key: { in: MAIL_KEYS } } })

let serial = 0
const newEmail = () => `it-signup-${Date.now()}-${serial++}@integration.test`

/** 最後に送られたメール */
function lastMail(): { to: string; subject: string; text: string } {
  const call = send.mock.calls.at(-1)
  if (!call) throw new Error('メールが送られていません')
  return call[0]
}

/** 最後に送られたメールのリンクから、トークンを取り出す */
function lastToken(page: 'verify-email' | 'reset-password'): string {
  const match = new RegExp(`/auth/${page}\\?token=([a-f0-9]{64})`).exec(lastMail().text)
  if (!match) throw new Error(`メールに /auth/${page} のリンクがありません`)
  return match[1]
}

async function register(name = '登録する人') {
  const email = newEmail()
  await signUp({ name, email }, ADDRESS, now)
  const user = await prisma.user.findUniqueOrThrow({ where: { email } })
  trackUser(user.id)
  return { email, user, token: lastToken('verify-email') }
}

const password = (value = 'password123') => ({ password: value, passwordConfirm: value })

let savedKey: string | undefined
beforeAll(() => {
  savedKey = process.env.RESEND_API_KEY
  // 送信の経路（代役の resend）を通すための値。実際には送られない
  process.env.RESEND_API_KEY = 're_integration_mocked'
})

beforeEach(async () => {
  send.mockReset()
  send.mockResolvedValue({ error: null })
  // 1日の回数は、テストごとに0から数える
  await clearMailCounts()
})

afterAll(async () => {
  process.env.RESEND_API_KEY = savedKey
  await clearMailCounts()
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('新規登録', () => {
  it('登録した直後は、パスワードを持たない未確認の状態。メールのリンクからパスワードを決めると、登録が終わる', async () => {
    const { email, user, token } = await register()
    expect(user).toMatchObject({ role: 'member', emailVerified: null, password: null, emailNotifications: true })
    expect(lastMail().to).toBe(email)
    expect(await isLinkUsable('verify', token, later(HOUR))).toBe(true)

    expect(await setPasswordWithLink('verify', { token, ...password() }, later(HOUR))).toEqual({ email })
    const done = await prisma.user.findUniqueOrThrow({ where: { email } })
    expect(done.emailVerified).toEqual(later(HOUR))
    expect(done.password).not.toBe('password123')
    expect(await bcrypt.compare('password123', done.password!)).toBe(true)

    // リンクは1回しか使えない
    expect(await isLinkUsable('verify', token, later(HOUR))).toBe(false)
    await expect(setPasswordWithLink('verify', { token, ...password('another1234') }, later(HOUR))).rejects.toThrow(ValidationError)
  })

  it('リンクの値そのものは保存しない（データベースを見られても、リンクを作れない）', async () => {
    const { user, token } = await register()
    const stored = await prisma.verificationToken.findFirstOrThrow({ where: { identifier: `verify:${user.id}` } })
    expect(stored.token).not.toBe(token)
    expect(stored.token).toBe(createHash('sha256').update(token).digest('hex'))
    // 保存されている値をリンクに入れても、使えない
    expect(await isLinkUsable('verify', stored.token, now)).toBe(false)
  })

  it('24時間を過ぎたリンクは使えない', async () => {
    const { email, token } = await register()
    expect(await isLinkUsable('verify', token, later(24 * HOUR))).toBe(true)
    expect(await isLinkUsable('verify', token, later(24 * HOUR + 1000))).toBe(false)
    await expect(setPasswordWithLink('verify', { token, ...password() }, later(25 * HOUR))).rejects.toThrow('期限切れです')
    expect(await prisma.user.findUniqueOrThrow({ where: { email } })).toMatchObject({ emailVerified: null, password: null })
  })

  it('形の正しくないトークンは使えない', async () => {
    for (const token of ['abc', null, 'g'.repeat(64), 'a'.repeat(64)]) {
      expect(await isLinkUsable('verify', token, now)).toBe(false)
      await expect(setPasswordWithLink('verify', { token, ...password() }, now)).rejects.toThrow(ValidationError)
    }
  })

  it('短すぎるパスワード・確認と違うパスワードは決められず、リンクは使えるまま残る', async () => {
    const { token } = await register()
    await expect(setPasswordWithLink('verify', { token, ...password('short') }, later(1000))).rejects.toThrow('8文字以上')
    await expect(setPasswordWithLink('verify', { token, password: 'brandnew123', passwordConfirm: 'brandnew124' }, later(1000))).rejects.toThrow('一致しません')
    expect(await isLinkUsable('verify', token, later(1000))).toBe(true)
  })

  it('登録の済んだメールアドレスでは、もう一度登録できない（大文字・小文字が違っても同じ人）', async () => {
    const existing = await createTestUser('member')
    await expect(signUp({ name: '別人', email: existing.email }, ADDRESS, now)).rejects.toThrow('登録済みです')
    await expect(signUp({ name: '別人', email: existing.email.toUpperCase() }, ADDRESS, now)).rejects.toThrow('登録済みです')
    expect(await prisma.user.count({ where: { email: { equals: existing.email, mode: 'insensitive' } } })).toBe(1)
    expect(send).not.toHaveBeenCalled()
  })

  it('リンクを開かないまま登録し直すと、名前が入れ替わり、新しいリンクが届く（利用者は増えない）', async () => {
    const { email, user, token: first } = await register()
    await signUp({ name: '打ち直した名前', email }, ADDRESS, later(HOUR))
    const users = await prisma.user.findMany({ where: { email } })
    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({ id: user.id, name: '打ち直した名前' })
    // 古いリンクは使えなくなり、新しいリンクが使える
    expect(await isLinkUsable('verify', first, later(HOUR))).toBe(false)
    expect(await isLinkUsable('verify', lastToken('verify-email'), later(HOUR))).toBe(true)
  })

  it('他人のメールアドレスで先に登録されていても、パスワードを決められるのは、メールを受け取った本人だけ', async () => {
    // 以前の方式（登録のときにパスワードを決める）で、だれかが先にパスワードを入れていた状態を作る
    const { email, user } = await register('先回りした人')
    await prisma.user.update({ where: { id: user.id }, data: { password: await bcrypt.hash('attacker-pass', 4) } })

    // 本人が登録すると、先に入っていたパスワードは捨てられる
    await signUp({ name: '本人', email }, ADDRESS, later(HOUR))
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).password).toBeNull()

    // 本人が、届いたリンクから決めたパスワードだけが使える
    await setPasswordWithLink('verify', { token: lastToken('verify-email'), ...password('owner-pass-1') }, later(HOUR + MINUTE))
    const done = await prisma.user.findUniqueOrThrow({ where: { email } })
    expect(await bcrypt.compare('owner-pass-1', done.password!)).toBe(true)
    expect(await bcrypt.compare('attacker-pass', done.password!)).toBe(false)
  })

  it('続けて登録を押しても、確認メールは続けては送らない。2分たてば送る', async () => {
    const { email, token: first } = await register()
    expect(send).toHaveBeenCalledTimes(1)
    await signUp({ name: '登録する人', email }, ADDRESS, later(RESEND_INTERVAL_MS - 1000))
    expect(send).toHaveBeenCalledTimes(1)
    expect(await isLinkUsable('verify', first, later(RESEND_INTERVAL_MS - 1000))).toBe(true)
    await signUp({ name: '登録する人', email }, ADDRESS, later(RESEND_INTERVAL_MS + 1000))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('確認メールの送り直しも、続けては行わない', async () => {
    const { email, token: first } = await register()
    await resendVerification(email, ADDRESS, later(RESEND_INTERVAL_MS - 1000))
    expect(send).toHaveBeenCalledTimes(1)
    await resendVerification(email, ADDRESS, later(RESEND_INTERVAL_MS + 1000))
    expect(send).toHaveBeenCalledTimes(2)
    expect(lastToken('verify-email')).not.toBe(first)
  })

  it('メールを送れなかったときは、エラーを伝え、すぐにやり直せる（「送ったばかり」にしない）', async () => {
    const email = newEmail()
    send.mockResolvedValueOnce({ error: { message: 'rate limited' } })
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {})
    await expect(signUp({ name: '登録する人', email }, ADDRESS, now)).rejects.toThrow('メールを送れませんでした')
    errors.mockRestore()
    const user = await prisma.user.findUniqueOrThrow({ where: { email } })
    trackUser(user.id)
    expect(await prisma.verificationToken.count({ where: { identifier: `verify:${user.id}` } })).toBe(0)

    // 直後のやり直しで、メールが送られる
    await signUp({ name: '登録する人', email }, ADDRESS, later(1000))
    expect(send).toHaveBeenCalledTimes(2)
    expect(await isLinkUsable('verify', lastToken('verify-email'), later(1000))).toBe(true)
  })

  it('登録のないメールアドレスへの送り直しは、何もせず成功を返す（登録の有無を答えない）', async () => {
    await expect(resendVerification(newEmail(), ADDRESS, now)).resolves.toBeUndefined()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('ログインできなかった理由', () => {
  it('登録がまだ終わっていない人だけ「登録の途中」と答える', async () => {
    const { email, token } = await register()
    expect(await isPendingSignUp(email)).toBe(true)
    expect(await isPendingSignUp(email.toUpperCase())).toBe(true)
    expect(await isPendingSignUp(newEmail())).toBe(false)
    expect(await isPendingSignUp(undefined)).toBe(false)

    await setPasswordWithLink('verify', { token, ...password() }, later(HOUR))
    expect(await isPendingSignUp(email)).toBe(false)
  })
})

describe('パスワードの再設定', () => {
  it('メールのリンクから新しいパスワードを決められる。リンクは1回だけ使える', async () => {
    const member = await createTestUser('member', { passwordHash: await bcrypt.hash('old-password', 4) })
    await requestPasswordReset(member.email, now)
    const token = lastToken('reset-password')
    expect(lastMail().to).toBe(member.email)
    expect(await isLinkUsable('reset', token, later(1000))).toBe(true)

    await setPasswordWithLink('reset', { token, ...password('brandnew123') }, later(1000))
    const user = await prisma.user.findUniqueOrThrow({ where: { id: member.id } })
    expect(await bcrypt.compare('brandnew123', user.password!)).toBe(true)
    expect(await bcrypt.compare('old-password', user.password!)).toBe(false)
    // 変えた日時を残す（これより前のログインは無効になる）
    expect(user.passwordChangedAt).toEqual(later(1000))

    expect(await isLinkUsable('reset', token, later(2000))).toBe(false)
    await expect(setPasswordWithLink('reset', { token, ...password('another1234') }, later(2000))).rejects.toThrow(ValidationError)
  })

  it('大文字・小文字が違うメールアドレスで頼んでも、登録されているアドレスへ送る', async () => {
    const member = await createTestUser('member')
    await requestPasswordReset(member.email.toUpperCase(), now)
    expect(lastMail().to).toBe(member.email)
  })

  it('1時間を過ぎたリンクは使えない', async () => {
    const member = await createTestUser('member', { passwordHash: await bcrypt.hash('old-password', 4) })
    await requestPasswordReset(member.email, now)
    const token = lastToken('reset-password')
    expect(await isLinkUsable('reset', token, later(2 * HOUR))).toBe(false)
    await expect(setPasswordWithLink('reset', { token, ...password('brandnew123') }, later(2 * HOUR))).rejects.toThrow('期限切れです')
    expect(await bcrypt.compare('old-password', (await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).password!)).toBe(true)
  })

  it('登録の完了用のリンクでは再設定できず、再設定用のリンクでは登録を完了できない', async () => {
    const { email, token: verifyToken } = await register()
    expect(await isLinkUsable('reset', verifyToken, now)).toBe(false)
    await expect(setPasswordWithLink('reset', { token: verifyToken, ...password('brandnew123') }, now)).rejects.toThrow(ValidationError)

    await requestPasswordReset(email, now)
    const resetToken = lastToken('reset-password')
    expect(await isLinkUsable('verify', resetToken, now)).toBe(false)
    await expect(setPasswordWithLink('verify', { token: resetToken, ...password('brandnew123') }, now)).rejects.toThrow(ValidationError)
    expect(await prisma.user.findUniqueOrThrow({ where: { email } })).toMatchObject({ emailVerified: null, password: null })
  })

  it('登録の途中の人が再設定からパスワードを決めると、登録も終わる（メールを受け取れた＝本人）', async () => {
    const { email } = await register()
    await requestPasswordReset(email, now)
    await setPasswordWithLink('reset', { token: lastToken('reset-password'), ...password('brandnew123') }, later(1000))
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toEqual(later(1000))
  })

  it('ほかの人が「reset:」で始まるメールアドレスを登録しても、再設定のリンクは消えず、送り直しも止まらない', async () => {
    const victim = await createTestUser('member')
    await requestPasswordReset(victim.email, now)
    const token = lastToken('reset-password')

    const tricky = `reset:${victim.email}`
    await signUp({ name: '細工する人', email: tricky }, ADDRESS, later(MINUTE))
    trackUser((await prisma.user.findUniqueOrThrow({ where: { email: tricky } })).id)

    expect(await isLinkUsable('reset', token, later(2 * MINUTE))).toBe(true)
    // 2分たてば、ふつうに送り直せる
    await requestPasswordReset(victim.email, later(3 * MINUTE))
    expect(lastMail().to).toBe(victim.email)
    expect(lastToken('reset-password')).not.toBe(token)
  })

  it('再設定のメールも、続けては送らない', async () => {
    const member = await createTestUser('member')
    await requestPasswordReset(member.email, now)
    await requestPasswordReset(member.email, later(RESEND_INTERVAL_MS - 1000))
    expect(send).toHaveBeenCalledTimes(1)
    await requestPasswordReset(member.email, later(RESEND_INTERVAL_MS + 1000))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('登録のないメールアドレスには、何も送らない。エラーにもしない（登録の有無を答えない）', async () => {
    await expect(requestPasswordReset(newEmail(), now)).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('Google だけでログインしていた人も、パスワードを決められる', async () => {
    const google = await createTestUser('member', { passwordHash: null })
    await requestPasswordReset(google.email, now)
    await setPasswordWithLink('reset', { token: lastToken('reset-password'), ...password('brandnew123') }, later(1000))
    expect(await bcrypt.compare('brandnew123', (await prisma.user.findUniqueOrThrow({ where: { id: google.id } })).password!)).toBe(true)
  })
})

describe('メールを頼める回数', () => {
  it('1つの接続元からは、途中で回数が戻っても、サイト全体の分を使い切れない', () => {
    expect(2 * MAIL_REQUESTS_PER_ADDRESS - 1).toBeLessThan(Math.min(...Object.values(MAILS_PER_DAY)))
  })

  const useUp = (key: string, count: number) => prisma.rateLimit.create({ data: { key, count, resetAt: later(24 * HOUR) } })

  it('同じ接続元からは、上限までは送り、超えると断る（登録も、利用者の作成もしない）。ほかの接続元からは登録できる', async () => {
    await useUp(rateLimitKey('mail-from', ADDRESS), MAIL_REQUESTS_PER_ADDRESS - 1)
    await register()
    expect(send).toHaveBeenCalledTimes(1)

    const email = newEmail()
    await expect(signUp({ name: '押しつづける人', email }, ADDRESS, now)).rejects.toThrow('上限に達しました')
    expect(await prisma.user.count({ where: { email } })).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)

    const other = newEmail()
    await signUp({ name: 'ほかの人', email: other }, OTHER_ADDRESS, now)
    trackUser((await prisma.user.findUniqueOrThrow({ where: { email: other } })).id)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('サイト全体の上限までは送り、超えると断る。次の日にはまた送れる', async () => {
    const [first, second] = [await createTestUser('member'), await createTestUser('member')]
    await useUp('mail-site:reset', MAILS_PER_DAY.reset - 1)
    await requestPasswordResetFromForm(first.email, ADDRESS, now)
    expect(send).toHaveBeenCalledTimes(1)
    await expect(requestPasswordResetFromForm(second.email, ADDRESS, now)).rejects.toThrow('上限に達しました')
    expect(send).toHaveBeenCalledTimes(1)
    // 再設定を使い切られても、登録はできる
    await register()
    expect(send).toHaveBeenCalledTimes(2)
    await requestPasswordResetFromForm(second.email, ADDRESS, later(24 * HOUR))
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('登録のないメールアドレスは、接続元の回数だけに数える（いたずらで、サイト全体の分を使い切らせない）', async () => {
    const count = async (key: string) => (await prisma.rateLimit.findUnique({ where: { key } }))?.count ?? 0
    await requestPasswordResetFromForm(newEmail(), ADDRESS, now)
    await resendVerification(newEmail(), ADDRESS, now)
    expect(await count(rateLimitKey('mail-from', ADDRESS))).toBe(2)
    expect(await count('mail-site:reset')).toBe(0)
    expect(await count('mail-site:verify')).toBe(0)
  })
})
