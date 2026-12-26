import { isPreviewSite } from '../deployment'

describe('確認用のサイトかどうか', () => {
  const before = process.env.VERCEL_ENV
  afterEach(() => {
    if (before === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = before
  })

  it.each([
    [undefined, false],
    ['production', false],
    ['preview', true],
    ['development', true],
  ])('VERCEL_ENV が %s なら %s', (value, expected) => {
    if (value === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = value
    expect(isPreviewSite()).toBe(expected)
  })
})
