/** @jest-environment node */
import { keyedHash, openSecret, sealSecret } from '../secret-box'

describe('秘密の値の暗号化', () => {
  const before = process.env.AUTH_SECRET
  beforeEach(() => {
    process.env.AUTH_SECRET = 'unit-test-secret'
  })
  afterAll(() => {
    process.env.AUTH_SECRET = before
  })

  it('元に戻せる。同じ値でも、毎回違う形になる', () => {
    const sealed = sealSecret('1//refresh', 'youtube')
    expect(sealed).not.toContain('refresh')
    expect(sealSecret('1//refresh', 'youtube')).not.toBe(sealed)
    expect(openSecret(sealed, 'youtube')).toBe('1//refresh')
  })

  it('用途が違う・書き換えられた・鍵が変わったときは、戻さない', () => {
    const sealed = sealSecret('value', 'youtube')
    expect(openSecret(sealed, 'other')).toBeNull()
    const [version, iv, tag, body] = sealed.split('.')
    expect(openSecret([version, iv, tag, Buffer.from('zzzzz').toString('base64url')].join('.'), 'youtube')).toBeNull()
    expect(openSecret([version, iv, tag.slice(0, 6), body].join('.'), 'youtube')).toBeNull()
    expect(openSecret('plain-text', 'youtube')).toBeNull()
    process.env.AUTH_SECRET = 'rotated'
    expect(openSecret(sealed, 'youtube')).toBeNull()
  })

  it('ハッシュは、同じ値なら同じ。用途か鍵が違えば別になり、元の値は残らない', () => {
    const hash = keyedHash('203.0.113.7', 'address')
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(keyedHash('203.0.113.7', 'address')).toBe(hash)
    expect(keyedHash('203.0.113.8', 'address')).not.toBe(hash)
    expect(keyedHash('203.0.113.7', 'other')).not.toBe(hash)
    process.env.AUTH_SECRET = 'rotated'
    expect(keyedHash('203.0.113.7', 'address')).not.toBe(hash)
  })
})
