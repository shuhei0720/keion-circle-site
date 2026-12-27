import { createPublicKey, verify } from 'node:crypto'
import { encryptPush, pushPublicKey, vapidHeader } from '../push-message'

beforeAll(() => {
  process.env.AUTH_SECRET = 'unit-test-secret'
})

it('RFC 8291 の見本と同じ暗号になる', () => {
  const body = encryptPush(
    'When I grow up, I want to be a watermelon',
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url') }
  )
  expect(body.toString('base64url')).toBe(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
  )
})

it('同じ中身でも、毎回ちがう暗号になる', () => {
  const keys = { p256dh: pushPublicKey(), auth: 'BTBZMqHH6r4Tts7J_aSIgg' }
  expect(encryptPush('同じ', keys).equals(encryptPush('同じ', keys))).toBe(false)
})

it('送り主の証明は、配信元と期限と連絡先を書いて署名する。公開鍵で確かめられる', () => {
  const now = new Date('2027-01-10T03:00:00.000Z')
  const [, token, key] = /^vapid t=(\S+), k=(\S+)$/.exec(vapidHeader('https://web.push.apple.com/abc?x=1', 'https://example.com', now))!
  const [head, claims, signature] = token.split('.')
  expect(key).toBe(pushPublicKey())
  expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ aud: 'https://web.push.apple.com', exp: now.getTime() / 1000 + 12 * 60 * 60, sub: 'https://example.com' })
  const point = Buffer.from(key, 'base64url')
  const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
  expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true)
})
