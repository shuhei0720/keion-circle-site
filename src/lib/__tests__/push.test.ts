import { parsePushDevice } from '../push'

const KEYS = { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url'), auth: Buffer.alloc(16, 9).toString('base64url') }
const parse = (endpoint: unknown, keys: unknown = KEYS) => parsePushDevice({ endpoint, expirationTime: null, keys })

afterEach(() => {
  delete process.env.PUSH_DEV_ENDPOINT
})

it.each([
  'https://web.push.apple.com/QGt0abc',
  'https://fcm.googleapis.com/fcm/send/abc:def',
  'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
  'https://wns2-pn1p.notify.windows.com/w/?token=abc',
])('通知の配信元の URL を受け取る: %s', (endpoint) => {
  expect(parse(endpoint)).toEqual({ endpoint, ...KEYS })
})

it.each([
  ['別のサイト', 'https://example.com/push'],
  ['暗号化しない通信', 'http://web.push.apple.com/abc'],
  ['名前が似たサイト', 'https://web.push.apple.com.example.com/abc'],
  ['名前の前に付け足したサイト', 'https://evil-fcm.googleapis.com/abc'],
  ['ポート付き', 'https://web.push.apple.com:8443/abc'],
  ['利用者名の付いた URL', 'https://web.push.apple.com@example.com/abc'],
  ['配信元の前に利用者名', 'https://user:pass@web.push.apple.com/abc'],
  ['サーバーの中のアドレス', 'http://169.254.169.254/latest'],
  ['手元の代役（設定していないとき）', 'http://localhost:3901/push/a'],
  ['空白付き', ' https://web.push.apple.com/abc'],
  ['書き方だけが違う', 'https://WEB.push.apple.com/abc'],
  ['いらないポート', 'https://web.push.apple.com:443/abc'],
  ['印を付け足したもの', 'https://web.push.apple.com/abc#1'],
  ['空の印を付け足したもの', 'https://web.push.apple.com/abc#'],
  ['長すぎる', `https://web.push.apple.com/${'a'.repeat(1000)}`],
  ['URL でない', 'abc'],
  ['文字でない', 1],
])('ほかの送り先は断る: %s', (_label, endpoint) => {
  expect(() => parse(endpoint)).toThrow('このブラウザの通知には送れません')
})

it('手元の代役は、設定した場所の下だけ。手元のほかの場所と、手元でないものは断る', () => {
  process.env.PUSH_DEV_ENDPOINT = 'http://localhost:3901/push'
  expect(parse('http://localhost:3901/push/a').endpoint).toBe('http://localhost:3901/push/a')
  expect(() => parse('http://localhost:3901/storage')).toThrow()
  expect(() => parse('http://localhost:3901/push/../storage')).toThrow()
  process.env.PUSH_DEV_ENDPOINT = 'https://example.com/push'
  expect(() => parse('https://example.com/push/a')).toThrow()
})

it.each([
  ['無い', null],
  ['短い公開鍵', { ...KEYS, p256dh: KEYS.auth }],
  ['形の違う公開鍵', { ...KEYS, p256dh: Buffer.alloc(65, 7).toString('base64url') }],
  ['短い合い言葉', { ...KEYS, auth: 'abc' }],
  ['使えない文字', { ...KEYS, auth: `${KEYS.auth.slice(0, -1)}\n` }],
  ['文字でない', { p256dh: 1, auth: {} }],
])('鍵がおかしいものは断る: %s', (_label, keys) => {
  expect(() => parse('https://web.push.apple.com/abc', keys)).toThrow('このブラウザの通知には送れません')
})

it('中身が無くても、止まらずに断る', () => {
  for (const value of [null, undefined, 'abc', {}]) expect(() => parsePushDevice(value)).toThrow('このブラウザの通知には送れません')
})
