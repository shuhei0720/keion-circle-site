import bcrypt from 'bcryptjs'
import { ValidationError } from '@/lib/errors'
import { cleanUpTestData, createTestUser, prisma, trackUser } from '@/test-support/integration'
import { RESEND_INTERVAL_MS } from '../auth.logic'
import { isResetTokenUsable, isUnverifiedLogin, requestPasswordReset, resendVerification, resetPassword, signUp, verifyEmail } from '../auth.service'

const now = new Date('2027-01-10T03:00:00Z')
const later = (ms: number) => new Date(now.getTime() + ms)
const HOUR = 60 * 60 * 1000

let serial = 0
const newEmail = () => `it-signup-${Date.now()}-${serial++}@integration.test`

async function register(over: Record<string, unknown> = {}) {
  const email = newEmail()
  await signUp({ name: '登録する人', email, password: 'password123', passwordConfirm: 'password123', ...over }, now)
  const user = await prisma.user.findUniqueOrThrow({ where: { email } })
  trackUser(user.id)
  return { email, user }
}

const tokenOf = async (identifier: string) => (await prisma.verificationToken.findFirstOrThrow({ where: { identifier } })).token

// テストではメールを送らない（送信を省いたという警告が毎回出るので、出力だけ止める）
beforeAll(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterAll(async () => {
  jest.restoreAllMocks()
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('新規登録とメールの確認', () => {
  it('登録した直後はメール未確認。メールのリンクを開くと確認済みになる', async () => {
    const { email, user } = await register()
    expect(user).toMatchObject({ role: 'member', emailVerified: null, emailNotifications: true })
    expect(user.password).not.toBe('password123')
    expect(await bcrypt.compare('password123', user.password!)).toBe(true)

    const token = await tokenOf(email)
    expect(await verifyEmail(token, later(HOUR))).toBe('verified')
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toEqual(later(HOUR))
    // リンクは1回しか使えない
    expect(await verifyEmail(token, later(HOUR))).toBe('invalid')
  })

  it('24時間を過ぎたリンクは使えない', async () => {
    const { email } = await register()
    expect(await verifyEmail(await tokenOf(email), later(25 * HOUR))).toBe('expired')
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBeNull()
  })

  it('形の正しくないトークンは、データベースを見るまでもなく断る', async () => {
    expect(await verifyEmail('abc', now)).toBe('invalid')
    expect(await verifyEmail(null, now)).toBe('invalid')
    expect(await verifyEmail('g'.repeat(64), now)).toBe('invalid')
  })

  it('確認済みのメールアドレスでは、もう一度登録できない', async () => {
    const existing = await createTestUser('member')
    await expect(signUp({ name: '別人', email: existing.email, password: 'password123', passwordConfirm: 'password123' }, now)).rejects.toThrow('すでに登録されています')
  })

  it('確認メールを開かないまま登録し直すと、新しい内容で上書きされる（ユーザーは増えない）', async () => {
    const { email, user } = await register()
    await signUp({ name: '打ち直した名前', email, password: 'newpassword1', passwordConfirm: 'newpassword1' }, later(HOUR))
    const users = await prisma.user.findMany({ where: { email } })
    expect(users).toHaveLength(1)
    expect(users[0].id).toBe(user.id)
    expect(users[0].name).toBe('打ち直した名前')
    expect(await bcrypt.compare('newpassword1', users[0].password!)).toBe(true)
  })

  it('確認メールの送り直しは、続けては行わない（短時間の連続送信を防ぐ）', async () => {
    const { email } = await register()
    const first = await tokenOf(email)
    await resendVerification(email, later(RESEND_INTERVAL_MS - 1000))
    expect(await tokenOf(email)).toBe(first)
    await resendVerification(email, later(RESEND_INTERVAL_MS + 1000))
    expect(await tokenOf(email)).not.toBe(first)
  })

  it('登録のないメールアドレスへの送り直しは、何もせず成功を返す（登録の有無を答えない）', async () => {
    const email = newEmail()
    await expect(resendVerification(email, now)).resolves.toBeUndefined()
    expect(await prisma.verificationToken.count({ where: { identifier: email } })).toBe(0)
  })
})

describe('ログイン前の確認', () => {
  it('パスワードが合っているときだけ「メール未確認」と答える', async () => {
    const { email } = await register()
    expect(await isUnverifiedLogin(email, 'password123')).toBe(true)
    expect(await isUnverifiedLogin(email, 'wrong-password')).toBe(false)
    expect(await isUnverifiedLogin(newEmail(), 'password123')).toBe(false)
  })

  it('確認済みの人には「メール未確認」と答えない', async () => {
    const { email } = await register()
    await verifyEmail(await tokenOf(email), later(HOUR))
    expect(await isUnverifiedLogin(email, 'password123')).toBe(false)
  })
})

describe('パスワードの再設定', () => {
  it('メールのリンクから新しいパスワードを設定できる。リンクは1回だけ使える', async () => {
    const { email } = await register()
    await requestPasswordReset(email, now)
    const token = await tokenOf(`reset:${email}`)
    expect(await isResetTokenUsable(token, later(1000))).toBe(true)

    await resetPassword({ token, password: 'brandnew123', passwordConfirm: 'brandnew123' }, later(1000))
    const user = await prisma.user.findUniqueOrThrow({ where: { email } })
    expect(await bcrypt.compare('brandnew123', user.password!)).toBe(true)
    // メールを受け取れた＝本人なので、未確認だった人は確認済みになる
    expect(user.emailVerified).toEqual(later(1000))

    expect(await isResetTokenUsable(token, later(2000))).toBe(false)
    await expect(resetPassword({ token, password: 'another1234', passwordConfirm: 'another1234' }, later(2000))).rejects.toThrow(ValidationError)
  })

  it('1時間を過ぎたリンクは使えない', async () => {
    const { email } = await register()
    await requestPasswordReset(email, now)
    const token = await tokenOf(`reset:${email}`)
    expect(await isResetTokenUsable(token, later(2 * HOUR))).toBe(false)
    await expect(resetPassword({ token, password: 'brandnew123', passwordConfirm: 'brandnew123' }, later(2 * HOUR))).rejects.toThrow('期限が切れています')
    expect(await bcrypt.compare('password123', (await prisma.user.findUniqueOrThrow({ where: { email } })).password!)).toBe(true)
  })

  it('メール確認用のトークンでは、パスワードを変えられない', async () => {
    const { email } = await register()
    const verifyToken = await tokenOf(email)
    expect(await isResetTokenUsable(verifyToken, now)).toBe(false)
    await expect(resetPassword({ token: verifyToken, password: 'brandnew123', passwordConfirm: 'brandnew123' }, now)).rejects.toThrow(ValidationError)
    expect(await bcrypt.compare('password123', (await prisma.user.findUniqueOrThrow({ where: { email } })).password!)).toBe(true)
  })

  it('パスワード再設定用のトークンでは、メール確認を済ませられない', async () => {
    const { email } = await register()
    await requestPasswordReset(email, now)
    expect(await verifyEmail(await tokenOf(`reset:${email}`), later(1000))).toBe('invalid')
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBeNull()
  })

  it('短すぎるパスワード・確認と違うパスワードは設定できず、リンクは使えるまま残る', async () => {
    const { email } = await register()
    await requestPasswordReset(email, now)
    const token = await tokenOf(`reset:${email}`)
    await expect(resetPassword({ token, password: 'short', passwordConfirm: 'short' }, later(1000))).rejects.toThrow('8文字以上')
    await expect(resetPassword({ token, password: 'brandnew123', passwordConfirm: 'brandnew124' }, later(1000))).rejects.toThrow('一致しません')
    expect(await isResetTokenUsable(token, later(1000))).toBe(true)
  })

  it('登録のないメールアドレスには、何も作らず成功を返す（登録の有無を答えない）', async () => {
    const email = newEmail()
    await expect(requestPasswordReset(email, now)).resolves.toBeUndefined()
    expect(await prisma.verificationToken.count({ where: { identifier: `reset:${email}` } })).toBe(0)
  })

  it('Google だけでログインしていた人も、パスワードを設定できる', async () => {
    const google = await createTestUser('member', { passwordHash: null })
    await requestPasswordReset(google.email, now)
    const token = await tokenOf(`reset:${google.email}`)
    await resetPassword({ token, password: 'brandnew123', passwordConfirm: 'brandnew123' }, later(1000))
    expect(await bcrypt.compare('brandnew123', (await prisma.user.findUniqueOrThrow({ where: { id: google.id } })).password!)).toBe(true)
  })
})
