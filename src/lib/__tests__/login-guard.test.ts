/**
 * @jest-environment node
 */
import { clientAddress, isLoginStillValid } from '@/lib/login-guard'

describe('isLoginStillValid', () => {
  const changedAt = new Date('2027-01-10T03:00:00Z')

  it('パスワードを変えたことが無い人のログインは有効（以前のバージョンで発行されたログインも切らない）', () => {
    expect(isLoginStillValid(null, undefined)).toBe(true)
    expect(isLoginStillValid(null, 0)).toBe(true)
    expect(isLoginStillValid(undefined, undefined)).toBe(true)
  })

  it('ログインのあとでパスワードが変えられたら無効', () => {
    expect(isLoginStillValid(changedAt, changedAt.getTime() - 1)).toBe(false)
    expect(isLoginStillValid(changedAt, 0)).toBe(false)
    expect(isLoginStillValid(changedAt, undefined)).toBe(false)
  })

  it('パスワードを変えたあとにログインし直したものは有効', () => {
    expect(isLoginStillValid(changedAt, changedAt.getTime())).toBe(true)
  })

  it('数値でない値が入っていたら、変える前のログインとして扱う', () => {
    expect(isLoginStillValid(changedAt, String(changedAt.getTime()))).toBe(false)
  })
})

describe('clientAddress', () => {
  it('x-forwarded-for の先頭を使う', () => {
    expect(clientAddress(new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }))).toBe('203.0.113.7')
  })

  it('無ければ x-real-ip、それも無ければ unknown', () => {
    expect(clientAddress(new Headers({ 'x-real-ip': '203.0.113.8' }))).toBe('203.0.113.8')
    expect(clientAddress(new Headers())).toBe('unknown')
  })
})
