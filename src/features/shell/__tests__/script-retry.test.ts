/** @jest-environment jsdom */
import { SCRIPT_RETRY } from '../script-retry'

const CHUNK = '/_next/static/chunks/a.js?dpl=1'
/** 頼んだときの URL */
let asked: string[] = []

beforeAll(() => {
  new Function(SCRIPT_RETRY)()
})
beforeEach(() => {
  asked = []
  document.head.innerHTML = ''
  jest.useFakeTimers()
  const append = document.head.appendChild.bind(document.head)
  jest.spyOn(document.head, 'appendChild').mockImplementation((node) => {
    asked.push((node as unknown as HTMLScriptElement).getAttribute('src') ?? '')
    return append(node)
  })
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

/** いちばん新しいスクリプトの読み込みを、失敗させる */
const fail = () => [...document.querySelectorAll('script')].at(-1)!.dispatchEvent(new Event('error'))
function addScript(src: string) {
  const script = document.createElement('script')
  script.setAttribute('src', src)
  document.head.append(script)
}

it('届かなかったプログラムを、違う URL で頼み直す。頼んだあとは、元の名前に戻す', () => {
  addScript(CHUNK)
  fail()
  jest.advanceTimersByTime(0)
  expect(asked).toEqual([expect.stringMatching(/^http:\/\/localhost\/_next\/static\/chunks\/a\.js\?dpl=1&retry=\d+$/)])
  expect([...document.querySelectorAll('script')].map((script) => script.getAttribute('src'))).toEqual([CHUNK, CHUNK])
})

it('間をあけて5回まで頼む。同じ URL は2度使わない', () => {
  addScript(CHUNK)
  for (const seconds of [0, 2, 4, 8, 16]) {
    const before = asked.length
    fail()
    if (seconds > 0) {
      jest.advanceTimersByTime(seconds * 1000 - 1)
      expect(asked).toHaveLength(before)
    }
    jest.advanceTimersByTime(1)
    expect(asked).toHaveLength(before + 1)
  }
  fail()
  jest.advanceTimersByTime(60_000)
  expect(new Set(asked).size).toBe(5)
})

it.each(['https://example.com/_next/static/chunks/a.js', '/other.js'])('サイトのプログラムでなければ、何もしない: %s', (src) => {
  addScript(src)
  fail()
  jest.advanceTimersByTime(60_000)
  expect(asked).toEqual([])
})
