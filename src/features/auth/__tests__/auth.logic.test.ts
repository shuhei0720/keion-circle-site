/**
 * @jest-environment node
 */
import { ValidationError } from '@/lib/errors'
import {
  RESET_TOKEN_MS,
  emailFromResetIdentifier,
  isVerifyIdentifier,
  parseEmail,
  parsePassword,
  parseSignUp,
  resetIdentifier,
  safeReturnPath,
  sentRecently,
} from '../auth.logic'

const signUp = (over: Record<string, unknown> = {}) => ({ name: ' 高橋 翔 ', email: ' sho@example.com ', password: 'password123', passwordConfirm: 'password123', ...over })

describe('parseSignUp', () => {
  it('名前とメールアドレスの前後の空白を取る', () => {
    expect(parseSignUp(signUp())).toEqual({ name: '高橋 翔', email: 'sho@example.com', password: 'password123' })
  })

  it('メールアドレスの大文字・小文字は変えない（登録済みの人がログインできなくならないように）', () => {
    expect(parseSignUp(signUp({ email: 'Sho@Example.com' })).email).toBe('Sho@Example.com')
  })

  it.each([
    ['名前が空', { name: '   ' }, '名前を入力してください'],
    ['名前が長すぎる', { name: 'あ'.repeat(41) }, '40文字以内'],
    ['メールアドレスが空', { email: '' }, 'メールアドレスを入力してください'],
    ['メールアドレスに @ が無い', { email: 'sho.example.com' }, '形が正しくありません'],
    ['メールアドレスに空白がある', { email: 'sho @example.com' }, '形が正しくありません'],
    ['パスワードが短い', { password: '1234567', passwordConfirm: '1234567' }, '8文字以上'],
    ['確認用と一致しない', { passwordConfirm: 'password124' }, '一致しません'],
    ['文字列でない値', { name: 1, email: {}, password: [] }, '名前を入力してください'],
  ])('%s ときはエラー', (_name, over, message) => {
    expect(() => parseSignUp(signUp(over))).toThrow(ValidationError)
    expect(() => parseSignUp(signUp(over))).toThrow(message)
  })
})

describe('parsePassword', () => {
  it('8文字ちょうどは通る', () => {
    expect(parsePassword('12345678')).toBe('12345678')
  })

  it('前後の空白も文字として扱う（勝手に削らない）', () => {
    expect(parsePassword(' 1234567')).toBe(' 1234567')
  })

  it('72バイトを超えるとエラー（切り捨てられて別のパスワードでも通るのを防ぐ）', () => {
    expect(parsePassword('a'.repeat(72))).toHaveLength(72)
    expect(() => parsePassword('a'.repeat(73))).toThrow('長すぎます')
    expect(() => parsePassword('あ'.repeat(25))).toThrow('長すぎます')
  })
})

describe('parseEmail', () => {
  it('255文字以上はエラー', () => {
    expect(() => parseEmail(`${'a'.repeat(250)}@example.com`)).toThrow('形が正しくありません')
  })
})

describe('トークンの識別子', () => {
  it('再設定用の識別子から、メールアドレスを取り出せる', () => {
    expect(emailFromResetIdentifier(resetIdentifier('sho@example.com'))).toBe('sho@example.com')
  })

  it('メール確認用のトークンでは、パスワードを再設定できない', () => {
    expect(emailFromResetIdentifier('sho@example.com')).toBeNull()
  })

  it('再設定用のトークンでは、メール確認を済ませられない', () => {
    expect(isVerifyIdentifier(resetIdentifier('sho@example.com'))).toBe(false)
    expect(isVerifyIdentifier('sho@example.com')).toBe(true)
  })

  it('メールアドレスの中に reset: があっても、先頭だけを見る', () => {
    expect(emailFromResetIdentifier('reset:reset:a@example.com')).toBe('reset:a@example.com')
    expect(emailFromResetIdentifier('reset:')).toBeNull()
  })
})

describe('sentRecently', () => {
  const now = new Date('2027-01-10T12:00:00Z')

  it('1分前に送ったものは「送ったばかり」', () => {
    const expires = new Date(now.getTime() - 60_000 + RESET_TOKEN_MS)
    expect(sentRecently(expires, RESET_TOKEN_MS, now)).toBe(true)
  })

  it('3分前に送ったものは、送り直せる', () => {
    const expires = new Date(now.getTime() - 180_000 + RESET_TOKEN_MS)
    expect(sentRecently(expires, RESET_TOKEN_MS, now)).toBe(false)
  })

  it('トークンが無ければ、送れる', () => {
    expect(sentRecently(null, RESET_TOKEN_MS, now)).toBe(false)
  })
})

describe('safeReturnPath', () => {
  it.each(['/posts', '/polls/abc?x=1', '/schedule#top'])('サイト内のパス %s はそのまま', (path) => expect(safeReturnPath(path)).toBe(path))

  it.each(['https://evil.example/', '//evil.example/', '/\\evil.example', 'javascript:alert(1)', 'posts', '', null, undefined, 42])('外部や不正な値 %p はホームにする', (value) => {
    expect(safeReturnPath(value)).toBe('/')
  })

  it('ログイン画面や登録画面には戻さない', () => {
    expect(safeReturnPath('/auth/signin')).toBe('/')
    expect(safeReturnPath('/auth/signup?x=1')).toBe('/')
  })
})
