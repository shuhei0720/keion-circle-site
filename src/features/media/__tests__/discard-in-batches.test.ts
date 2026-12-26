import { discardInBatches } from '../discard-in-batches'

const urls = (count: number) => Array.from({ length: count }, (_, i) => `https://example.com/${i}.webp`)

it('20件ずつに分けて頼む。1件も無ければ頼まない', () => {
  const discard = jest.fn(async () => {})
  discardInBatches(discard, urls(41))
  expect(discard.mock.calls).toEqual([[urls(41).slice(0, 20)], [urls(41).slice(20, 40)], [urls(41).slice(40)]])
  discard.mockClear()
  discardInBatches(discard, [])
  expect(discard).not.toHaveBeenCalled()
})

it('消せなくても、画面は止まらない', async () => {
  discardInBatches(async () => Promise.reject(new Error('通信が切れた')), urls(1))
  await Promise.resolve()
})
