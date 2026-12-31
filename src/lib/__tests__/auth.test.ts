/** @jest-environment node */
// ログインの設定（src/lib/auth.ts）のうち、Google から戻ってきたときの判定を、設定を取り出してじかに呼んで確かめる
import NextAuth from 'next-auth'
import { log } from '@/lib/logging/logger'
import '../auth'

type SignIn = (params: { user: { email: string; name?: string }; account: { provider: string }; profile?: unknown }) => Promise<boolean>

const user = { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() }

jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: (...args: unknown[]) => user.findUnique(...args), findMany: (...args: unknown[]) => user.findMany(...args), create: (...args: unknown[]) => user.create(...args), update: (...args: unknown[]) => user.update(...args) } },
}))
jest.mock('@/lib/logging/logger', () => ({ log: { error: jest.fn(), warn: jest.fn(), info: jest.fn() } }))
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(() => ({})) }))
jest.mock('next-auth/providers/google', () => ({ __esModule: true, default: (config: unknown) => config }))
jest.mock('next-auth/providers/credentials', () => ({ __esModule: true, default: (config: unknown) => config }))

// src/lib/auth.ts が NextAuth に渡した設定から、signIn と redirect を取り出す
const signIn: SignIn = (NextAuth as unknown as jest.Mock).mock.calls[0][0].callbacks.signIn
type Redirect = (params: { url: string; baseUrl: string }) => Promise<string>
const redirect: Redirect = (NextAuth as unknown as jest.Mock).mock.calls[0][0].callbacks.redirect
const fromGoogle = (profile: unknown) => signIn({ user: { email: 'taro@example.com', name: '太郎' }, account: { provider: 'google' }, profile })

beforeEach(() => {
  jest.mocked(log.warn).mockClear()
  for (const mock of Object.values(user)) mock.mockReset().mockResolvedValue(null)
  user.findMany.mockResolvedValue([])
})

describe('Google から戻ってきたとき（signIn）', () => {
  it.each([[{ email_verified: false }], [{ email_verified: 'false' }]])('Google が「このアドレスは確かめていない」と答えたら %p、ログインさせず、利用者を探しも作りもしない', async (profile) => {
    user.findUnique.mockResolvedValue({ id: 'taro', emailVerified: null })
    expect(await fromGoogle(profile)).toBe(false)
    for (const mock of Object.values(user)) expect(mock).not.toHaveBeenCalled()
    // 止められた人の画面には理由が出ないので、記録に残す
    expect(log.warn).toHaveBeenCalledWith('auth.googleUnverifiedEmail')
  })

  it.each([[{ email_verified: true }], [{}], [undefined]])('確かめてあるか、印が無ければ %p、いままでどおり通して、いない人は作る', async (profile) => {
    expect(await fromGoogle(profile)).toBe(true)
    expect(user.create).toHaveBeenCalledTimes(1)
    expect(user.create.mock.calls[0][0].data).toMatchObject({ email: 'taro@example.com', role: 'member' })
  })

  it('確認が済んでいない登録は、Google で確かめられたら、確認済みにして、登録のときのパスワードを捨てる', async () => {
    user.findUnique.mockResolvedValueOnce({ id: 'taro' }).mockResolvedValueOnce({ emailVerified: null })
    expect(await fromGoogle({ email_verified: true })).toBe(true)
    expect(user.create).not.toHaveBeenCalled()
    expect(user.update.mock.calls[0][0]).toMatchObject({ where: { id: 'taro' }, data: { password: null } })
  })
})

describe('ログインのあとの行き先（redirect）', () => {
  const baseUrl = 'https://site.example'

  it('サイトの中のパスと、同じサイトの URL は、そのまま使う', async () => {
    expect(await redirect({ url: '/posts', baseUrl })).toBe('https://site.example/posts')
    expect(await redirect({ url: 'https://site.example/schedule?month=2027-01', baseUrl })).toBe('https://site.example/schedule?month=2027-01')
  })

  it.each(['https://evil.example/', 'https://site.example.evil.example/', '//evil.example', 'javascript:alert(1)', 'ただの文字'])('ほかのサイトの URL と、読めないもの %p は、ホームへ', async (url) => {
    expect(await redirect({ url, baseUrl })).toBe(baseUrl)
  })

  it('2000文字までは読む。それより長いものは、読まずにホームへ', async () => {
    expect(await redirect({ url: `/${'a'.repeat(1999)}`, baseUrl })).toBe(`${baseUrl}/${'a'.repeat(1999)}`)
    expect(await redirect({ url: `/${'a'.repeat(2000)}`, baseUrl })).toBe(baseUrl)
  })

  it('長すぎる URL を読むのに、時間を使わない（ログインしていない人からも届く）', async () => {
    // 重ねる記号を何十万個も並べたホスト名。URL として読ませると、長さの2乗の時間がかかる（手元で10秒ほど）
    const started = Date.now()
    expect(await redirect({ url: `https://a${'\u0301\u0316'.repeat(160_000)}.com/`, baseUrl })).toBe(baseUrl)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
