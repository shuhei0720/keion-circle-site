/**
 * @jest-environment node
 */
import { ValidationError } from '@/lib/errors'
import { RESET_TOKEN_MS, VERIFY_TOKEN_MS, linkIdentifier, parseEmail, parseLinkIdentifier, parsePassword, parseSignUp, safeReturnPath, sentRecently } from '../auth.logic'

const signUp = (over: Record<string, unknown> = {}) => ({ name: ' 高橋 翔 ', email: ' sho@example.com ', ...over })

describe('parseSignUp', () => {
  it('名前とメールアドレスの前後の空白を取る', () => {
    expect(parseSignUp(signUp())).toEqual({ name: '高橋 翔', email: 'sho@example.com' })
  })

  it('名前の改行は空白にする', () => {
    expect(parseSignUp(signUp({ name: '高橋\n翔' })).name).toBe('高橋 翔')
  })

  it('メールアドレスの大文字・小文字は変えない（登録済みの人がログインできなくならないように）', () => {
    expect(parseSignUp(signUp({ email: 'Sho@Example.com' })).email).toBe('Sho@Example.com')
  })

  it.each([
    ['名前が空', { name: '   ' }, '名前を入力してください'],
    ['名前が長すぎる', { name: 'あ'.repeat(41) }, '40文字以内'],
    ['メールアドレスが空', { email: '' }, 'メールアドレスを入力してください'],
    ['メールアドレスに @ が無い', { email: 'sho.example.com' }, 'メールアドレスが正しくありません'],
    ['メールアドレスに空白がある', { email: 'sho @example.com' }, 'メールアドレスが正しくありません'],
    ['文字列でない値', { name: 1, email: {} }, '名前を入力してください'],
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

  it('72文字を超えるとエラー（切り捨てられて別のパスワードでも通るのを防ぐ）', () => {
    expect(parsePassword('a'.repeat(72))).toHaveLength(72)
    expect(() => parsePassword('a'.repeat(73))).toThrow('72文字以内')
  })

  it.each(['１２３４５６７８', 'pass１234', 'パスワードです1', 'password🎸'])('全角などの混ざった %s はエラー（次に半角で打つと合わない）', (value) => {
    expect(() => parsePassword(value)).toThrow('半角の英数字と記号')
  })

  it('半角の記号は使える', () => {
    expect(parsePassword('aB3~!@ #$')).toBe('aB3~!@ #$')
  })

  it('空白だけのパスワードは断る。ほかの文字が1つでもあれば通る', () => {
    expect(() => parsePassword(' '.repeat(8))).toThrow('空白だけのパスワードは使えません')
    expect(() => parsePassword(' '.repeat(72))).toThrow('空白だけのパスワードは使えません')
    expect(parsePassword(`${' '.repeat(7)}a`)).toBe(`${' '.repeat(7)}a`)
    // 短いときは、長さのほうを先に知らせる
    expect(() => parsePassword(' '.repeat(7))).toThrow('8文字以上')
  })
})

describe('parseEmail', () => {
  it('255文字以上はエラー', () => {
    const email = `${'a'.repeat(243)}@example.com`
    expect(email).toHaveLength(255)
    expect(() => parseEmail(email)).toThrow('メールアドレスが正しくありません')
  })

  it('254文字までは通す', () => {
    const email = `${'a'.repeat(242)}@example.com`
    expect(email).toHaveLength(254)
    expect(parseEmail(email)).toBe(email)
  })

  it.each(['sho\0@example.com', 'sh\u0001o@example.com', 'sho@exa\u007fmple.com', 'sho@example.com\u0085x'])('制御文字が入ったもの %p はエラー（登録できても、あとで探せない）', (email) => {
    expect(() => parseEmail(email)).toThrow('メールアドレスが正しくありません')
  })
})

describe('リンクの識別子', () => {
  it('種類と利用者の ID から作り、元に戻せる', () => {
    expect(linkIdentifier('verify', 'cmabc123')).toBe('verify:cmabc123')
    expect(parseLinkIdentifier(linkIdentifier('reset', 'cmabc123'))).toEqual({ kind: 'reset', userId: 'cmabc123' })
    expect(parseLinkIdentifier('verify:cmabc123')).toEqual({ kind: 'verify', userId: 'cmabc123' })
  })

  it.each(['sho@example.com', 'reset:sho@example.com', 'verify:', 'reset:a:b', 'other:cmabc123', ''])('この形でないもの %p は読まない（以前の、メールアドレスで作った識別子を含む）', (identifier) => {
    expect(parseLinkIdentifier(identifier)).toBeNull()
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

  it('ちょうど2分たったら、送り直せる', () => {
    expect(sentRecently(new Date(now.getTime() - 119_999 + RESET_TOKEN_MS), RESET_TOKEN_MS, now)).toBe(true)
    expect(sentRecently(new Date(now.getTime() - 120_000 + RESET_TOKEN_MS), RESET_TOKEN_MS, now)).toBe(false)
  })

  it('有効時間の長いトークンが混ざっていても、「送ったばかり」が続かない（作った時刻が未来になる場合）', () => {
    // 24時間有効のトークンを、1時間有効として逆算すると、作った時刻が23時間先になる
    const expires = new Date(now.getTime() + VERIFY_TOKEN_MS)
    expect(sentRecently(expires, RESET_TOKEN_MS, now)).toBe(false)
  })
})

describe('safeReturnPath', () => {
  it.each(['/posts', '/polls/abc?x=1', '/schedule#top'])('サイト内のパス %s はそのまま', (path) => expect(safeReturnPath(path)).toBe(path))

  it.each(['https://evil.example/', '//evil.example/', '/\\evil.example', 'javascript:alert(1)', 'posts', '', null, undefined, 42])('外部や不正な値 %p はホームにする', (value) => {
    expect(safeReturnPath(value)).toBe('/')
  })

  it.each([
    ['タブを挟んだ「//」', '/\t/evil.example'],
    ['改行を挟んだ「//」', '/\n/evil.example'],
    ['復帰を挟んだ「//」', '/\r/evil.example'],
    ['整えると「//」になるパス', '/.//evil.example'],
    ['整えると「//」になるパス（..）', '/x/..//evil.example'],
    ['途中のバックスラッシュ', '/posts\\..\\evil'],
    ['NUL 文字', '/posts\u0000'],
  ])('%s は、外部サイトの URL に化けるのでホームにする', (_name, value) => {
    expect(safeReturnPath(value)).toBe('/')
  })

  it('整えたあとのパスを返す（「..」でログイン画面へ戻す細工も通さない）', () => {
    expect(safeReturnPath('/posts/../schedule')).toBe('/schedule')
    expect(safeReturnPath('/posts/../auth/signin')).toBe('/')
  })

  it('ログイン画面や登録画面には戻さない', () => {
    expect(safeReturnPath('/auth/signin')).toBe('/')
    expect(safeReturnPath('/auth/signup?x=1')).toBe('/')
  })
})
