/** @jest-environment node */
import { openSecret, sealSecret } from '../secret-box'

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
})
