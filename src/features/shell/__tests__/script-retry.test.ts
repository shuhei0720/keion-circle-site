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
/** ページと一緒に来るプログラムには、async が付いている */
function addScript(src: string, page = true) {
  const script = document.createElement('script')
  script.toggleAttribute('async', page)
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

it('画面が動きだしたあとに頼まれたプログラムには、手を出さない', () => {
  addScript(CHUNK, false)
  fail()
  jest.advanceTimersByTime(60_000)
  expect(asked).toEqual([])
})

it('画面が動きだすまでは、Next.js があとから頼んだプログラムも頼み直す', () => {
  document.body.innerHTML = '<div class="slow-note"></div>'
  addScript(CHUNK, false)
  fail()
  jest.advanceTimersByTime(0)
  expect(asked).toHaveLength(1)
  document.body.innerHTML = ''
})

it('画面が動きだすまでは、取り直しが残っている失敗を Next.js に聞かせない', () => {
  const told = jest.fn()
  const failHeard = () => {
    document.scripts[document.scripts.length - 1].addEventListener('error', told)
    fail()
    jest.advanceTimersByTime(16_000)
    return told.mock.calls.length
  }
  document.body.innerHTML = '<div class="slow-note"></div>'
  addScript(CHUNK)
  expect([1, 2, 3, 4, 5].map(failHeard)).toEqual([0, 0, 0, 0, 0])
  expect(failHeard()).toBe(1)
  document.body.innerHTML = ''
  addScript(CHUNK)
  expect(failHeard()).toBe(2)
})

describe('このスクリプトより先に終わった読み込み', () => {
  const [HEARD, LOST] = ['/_next/static/chunks/heard.js', '/_next/static/chunks/lost.js']
  function finishPage() {
    addScript(HEARD)
    document.scripts[0].dispatchEvent(new Event('load'))
    addScript(LOST)
    // いまのブラウザが読みに行かないもの。jsdom は noModule を知らないので、値だけを付ける
    addScript('/_next/static/chunks/old.js', false)
    Object.assign(document.scripts[2], { noModule: true })
    window.dispatchEvent(new Event('load'))
  }

  it('画面が動きださないまま3秒たったら、結果を聞いていないものだけを頼み直す', () => {
    document.body.innerHTML = '<div class="slow-note"></div>'
    finishPage()
    jest.advanceTimersByTime(2999)
    expect(asked).toEqual([])
    jest.advanceTimersByTime(2)
    expect(asked).toEqual([expect.stringContaining(`${LOST}?retry=`)])
  })

  it('画面が動いていれば、何もしない', () => {
    document.body.innerHTML = ''
    finishPage()
    jest.advanceTimersByTime(60_000)
    expect(asked).toEqual([])
  })
})

it.each(['https://example.com/_next/static/chunks/a.js', '/other.js'])('サイトのプログラムでなければ、何もしない: %s', (src) => {
  addScript(src)
  fail()
  jest.advanceTimersByTime(60_000)
  expect(asked).toEqual([])
})
